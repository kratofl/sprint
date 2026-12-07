using System.Text.Json;
using Sprint.Desktop.Features.Dashes;
using Sprint.Desktop.Features.Devices;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// A dash's versions per scope: each keeps only what it changes, and every version matching the
/// device and car is laid on the dash, least specific first.
/// </summary>
public sealed class DashVariantTests
{
    private static DashPage Page(string name) => new() { Id = "p", Name = name, Widgets = [new DashWidget { Id = "gear", Type = "gear", Col = 0, Row = 0, ColSpan = 1, RowSpan = 1 }] };

    /// <summary>A version that renames the dash's page "p".</summary>
    private static DashVariant Variant(string pageName, string? device = null, string? game = null, string? carClass = null, string? car = null) => new()
    {
        Scope = new DashVariantScope { Device = device, Game = game, CarClass = carClass, Car = car },
        Changes = new DashVariantChanges { Pages = new() { ["p"] = new DashPageChanges { Name = pageName } } },
    };

    private static DashLayout Dash(params DashVariant[] variants) => new()
    {
        Id = "race",
        Name = "Race",
        GridCols = 10,
        GridRows = 9,
        Pages = [Page("Base")],
        Variants = [.. variants],
    };

    private static string Shows(DashLayout dash, string device, string car) =>
        DashVariants.For(dash, device, "LeMansUltimate", new DriverCar("LeMansUltimate", car).Class, car).Pages[0].Name;

    private static JsonElement Fixture() =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(TestEnv.RepoRoot, "app", "Sprint.Desktop.Tests", "Fixtures", "dash-variant-changes.json"))).RootElement;

    private static DashLayout FixtureDash() =>
        JsonSerializer.Deserialize<DashLayout>(Fixture().GetProperty("dash").GetRawText()) ?? throw new InvalidOperationException("The fixture has no dash.");

    private static DashWidget Widget(DashLayout layout, string pageId, string widgetId) =>
        DashLayoutEditor.FindPage(layout, pageId)?.Widgets.FirstOrDefault(widget => widget.Id == widgetId) ?? throw new InvalidOperationException($"No widget {widgetId} on {pageId}.");

    private static bool HasWidget(DashLayout layout, string pageId, string widgetId) =>
        DashLayoutEditor.FindPage(layout, pageId)?.Widgets.Any(widget => widget.Id == widgetId) == true;

    [Fact]
    public void For_LaysEveryMatchingVersionOn_TheMostSpecificLast()
    {
        DashLayout dash = Dash(
            Variant("Game", game: "LeMansUltimate"),
            Variant("Class", carClass: "Hypercar"),
            Variant("Wheel class", device: "wheel", carClass: "Hypercar"),
            Variant("Car", car: "Hypercar BMW"));

        Assert.Equal("Car", Shows(dash, "wheel", "Hypercar BMW"));
        Assert.Equal("Wheel class", Shows(dash, "wheel", "Hypercar Ferrari"));
        Assert.Equal("Class", Shows(dash, "button-box", "Hypercar Ferrari"));
        Assert.Equal("Game", Shows(dash, "wheel", "LMGT3 Porsche"));
    }

    [Fact]
    public void For_ShowsTheDashItselfWhereNoVariantMatches_AndKeepsItsNameAndAlerts()
    {
        DashLayout dash = Dash(Variant("Class", carClass: "Hypercar"));

        DashLayout itself = DashVariants.For(dash, "wheel", "LeMansUltimate", "LMGT3", "LMGT3 Porsche");
        Assert.Same(dash.Pages, itself.Pages);
        Assert.Null(itself.Variants);
        DashLayout shown = DashVariants.For(dash, "wheel", "LeMansUltimate", "Hypercar", "Hypercar BMW");
        Assert.Equal(("race", "Race", "Class"), (shown.Id, shown.Name, shown.Pages[0].Name));
        Assert.Same(dash.Alerts, shown.Alerts);
        Assert.Null(shown.Variants);
        Assert.Equal("Base", dash.Pages[0].Name);
    }

    [Fact]
    public void Resolve_ShowsTheDevicesDashAsItsVariantForTheCar()
    {
        DashLayout dash = Dash(Variant("Class", carClass: "Hypercar"));
        SavedDevice device = new() { Id = "wheel", Type = "screen", Driver = "vocore", Width = 800, Height = 480, DashId = "race" };

        Assert.Equal("Class", DevicePurposeLayouts.Resolve(device, [dash], new DriverCar("LeMansUltimate", "Hypercar BMW"))?.Pages[0].Name);
        Assert.Equal("Base", DevicePurposeLayouts.Resolve(device, [dash], new DriverCar("LeMansUltimate", "LMGT3 Porsche"))?.Pages[0].Name);
    }

    [Fact]
    public void For_ShowsTheSharedFixtureExactlyAsTheDesignerDoes()
    {
        JsonElement fixture = Fixture();
        DashLayout dash = FixtureDash();
        Assert.True(DashLayoutValidator.IsValid(dash));
        foreach (JsonElement expected in fixture.GetProperty("shows").EnumerateArray())
        {
            DashLayout shown = DashVariants.For(dash, expected.GetProperty("device").GetString() ?? "", expected.GetProperty("game").GetString() ?? "", expected.GetProperty("carClass").GetString(), expected.GetProperty("car").GetString() ?? "");
            Assert.True(DashVariantDiff.Same(expected.GetProperty("pages"), JsonSerializer.SerializeToElement(shown.Pages)), JsonSerializer.Serialize(shown.Pages));
            Assert.True(DashVariantDiff.Same(expected.GetProperty("idlePage"), JsonSerializer.SerializeToElement(shown.IdlePage)), JsonSerializer.Serialize(shown.IdlePage));
        }

        foreach (JsonElement expected in fixture.GetProperty("conflicts").EnumerateArray())
        {
            DashVariant variant = (dash.Variants ?? [])[expected.GetProperty("variant").GetInt32()];
            IReadOnlyList<DashVariantConflict> conflicts = DashVariants.Conflicts(dash, variant);
            Assert.Equal(expected.GetProperty("ids").EnumerateArray().Select(id => id.GetString()), conflicts.Where(conflict => conflict.PageId == expected.GetProperty("pageId").GetString()).Select(conflict => conflict.Widget.Id));

            // What each version stores is exactly the difference from what it inherits.
            Assert.True(DashVariantDiff.Same(variant.Changes, DashVariantDiff.Diff(DashVariants.Inherited(dash, variant), DashVariants.Shown(dash, variant), conflicts)));
        }
    }

    [Fact]
    public void AChangeToTheDash_ShowsUpInItsVersions()
    {
        DashLayout dash = FixtureDash();

        Assert.True(DashLayoutEditor.TryAddWidgetAt(dash, "driving", "delta", 1, 5, out DashWidget? added));
        Assert.NotNull(added);
        Widget(dash, "timing", "delta").ColSpan = 3;

        DashLayout hypercar = DashVariants.For(dash, "wheel", "LeMansUltimate", "Hypercar", "Hypercar Ferrari");
        Assert.True(HasWidget(hypercar, "driving", added.Id));
        Assert.Equal(3, Widget(hypercar, "timing", "delta").ColSpan);
        Assert.False(HasWidget(hypercar, "driving", "abs"));
        Assert.Equal("battery_bar", Widget(hypercar, "driving", "fuel").Type);
        Assert.True(HasWidget(DashVariants.For(dash, "wheel", "LeMansUltimate", "Hypercar", "Hypercar BMW"), "driving", added.Id));
    }

    [Fact]
    public void ACarVersion_SitsOnItsClassVersion()
    {
        DashLayout dash = FixtureDash();
        DashVariant bmw = (dash.Variants ?? [])[1];

        DashLayout inherited = DashVariants.Inherited(dash, bmw);
        Assert.False(HasWidget(inherited, "driving", "abs"));
        DashLayout shown = DashVariants.Shown(dash, bmw);
        Assert.Equal(("battery_bar", 3), (Widget(shown, "driving", "fuel").Type, Widget(shown, "driving", "tc").RowSpan));

        // Taking the class's version away shows the car's on the dash itself.
        dash.Variants?.RemoveAt(0);
        DashLayout alone = DashVariants.For(dash, "wheel", "LeMansUltimate", "Hypercar", "Hypercar BMW");
        Assert.True(HasWidget(alone, "driving", "abs"));
        Assert.Equal("fuel_bar", Widget(alone, "driving", "fuel").Type);
    }

    [Fact]
    public void AnInheritedWidgetThatDoesNotFit_IsLeftOutAndListed_AndTheDashStaysEditable()
    {
        DashLayout dash = FixtureDash();
        DashVariant hypercar = (dash.Variants ?? [])[0];
        DashLayout shown = DashVariants.Shown(dash, hypercar);

        Assert.False(HasWidget(shown, "driving", "spotter"));
        DashVariantConflict conflict = Assert.Single(DashVariants.Conflicts(dash, hypercar));
        Assert.Equal(("driving", "spotter", 7, 0), (conflict.PageId, conflict.Widget.Id, conflict.Widget.Col, conflict.Widget.Row));
        Assert.True(DashLayoutValidator.IsValid(dash));

        // The dash keeps changing the widget that has no room in the version: never refused for it.
        Assert.True(DashLayoutEditor.TrySetWidgetGeometry(dash, "driving", "spotter", 7, 0, 3, 1));
        Assert.True(DashLayoutValidator.IsValid(dash));
        Assert.Equal(3, Assert.Single(DashVariants.Conflicts(dash, hypercar)).Widget.ColSpan);
    }

    [Fact]
    public void AnInheritedWidgetInTheCellOfAVersionsEmptyStack_IsLeftOutAndListed()
    {
        DashLayout dash = Dash();
        dash.Pages[0].Widgets.Add(new DashWidget { Id = "spotter", Type = "spotter_bar", Col = 6, Row = 2, ColSpan = 2, RowSpan = 2 });
        DashVariant hypercar = new()
        {
            Scope = new DashVariantScope { Game = "LeMansUltimate", CarClass = "Hypercar" },
            Changes = new DashVariantChanges
            {
                Pages = new()
                {
                    ["p"] = new DashPageChanges
                    {
                        Groups =
                        [
                            new DashWidgetGroup { Id = "stack", Name = "Stack", Mode = DashGroupMode.OneAtATime, Col = 5, Row = 0, ColSpan = 5, RowSpan = 4 },
                            new DashWidgetGroup { Id = "layer", Name = "Layer 1", Parent = "stack" },
                        ],
                    },
                },
            },
        };
        dash.Variants = [hypercar];

        Assert.False(HasWidget(DashVariants.Shown(dash, hypercar), "p", "spotter"));
        Assert.Equal("spotter", Assert.Single(DashVariants.Conflicts(dash, hypercar)).Widget.Id);
        Assert.True(DashLayoutValidator.IsValid(dash));
    }

    [Fact]
    public void AVersionsOwnWidgetUnderAStackOfTheDash_Stays_AndTheStackGivesUpItsCellThere()
    {
        DashLayout dash = Dash();
        dash.Pages[0].Groups =
        [
            new DashWidgetGroup { Id = "stack", Name = "Stack", Mode = DashGroupMode.OneAtATime, Col = 5, Row = 0, ColSpan = 5, RowSpan = 4 },
            new DashWidgetGroup { Id = "layer", Name = "Layer 1", Parent = "stack" },
        ];
        DashWidget own = new() { Id = "x", Type = "delta", Col = 6, Row = 2, ColSpan = 2, RowSpan = 2 };
        DashVariant hypercar = new()
        {
            Scope = new DashVariantScope { Game = "LeMansUltimate", CarClass = "Hypercar" },
            Changes = new DashVariantChanges { Pages = new() { ["p"] = new DashPageChanges { Widgets = [own] } } },
        };
        dash.Variants = [hypercar];

        DashLayout shown = DashVariants.Shown(dash, hypercar);
        Assert.True(HasWidget(shown, "p", "x"));
        Assert.Empty(DashVariants.Conflicts(dash, hypercar));
        Assert.True(DashLayoutValidator.IsValid(dash));

        // Diffed again, the version keeps its widget and takes nothing of the stack as its own.
        DashPageChanges again = Assert.Single(DashVariantDiff.Diff(dash, shown, DashVariants.Conflicts(dash, hypercar)).Pages ?? []).Value;
        Assert.Equal("x", Assert.Single(again.Widgets ?? []).Id);
        Assert.Null(again.Groups);
    }

    [Fact]
    public void AVersionsOwnStackUnderAStackOfTheDash_KeepsTheDashValid()
    {
        DashLayout dash = Dash();
        dash.Pages[0].Groups =
        [
            new DashWidgetGroup { Id = "stack", Name = "Stack", Mode = DashGroupMode.OneAtATime, Col = 5, Row = 0, ColSpan = 5, RowSpan = 4 },
            new DashWidgetGroup { Id = "layer", Name = "Layer 1", Parent = "stack" },
        ];
        DashVariant hypercar = new()
        {
            Scope = new DashVariantScope { Game = "LeMansUltimate", CarClass = "Hypercar" },
            Changes = new DashVariantChanges
            {
                Pages = new()
                {
                    ["p"] = new DashPageChanges
                    {
                        Groups =
                        [
                            new DashWidgetGroup { Id = "mine", Name = "Mine", Mode = DashGroupMode.OneAtATime, Col = 6, Row = 2, ColSpan = 4, RowSpan = 4 },
                            new DashWidgetGroup { Id = "mine-layer", Name = "Layer 1", Parent = "mine" },
                        ],
                    },
                },
            },
        };
        dash.Variants = [hypercar];

        Assert.True(DashLayoutValidator.IsValid(dash));
    }

    [Fact]
    public void IsValid_RefusesAVariantWithNoScope_AScopeTwice_OrAWidgetOffTheGrid()
    {
        Assert.True(DashLayoutValidator.IsValid(Dash(Variant("Class", carClass: "Hypercar"), Variant("Car", car: "Hypercar BMW"))));
        Assert.False(DashLayoutValidator.IsValid(Dash(Variant("Nowhere"))));
        Assert.False(DashLayoutValidator.IsValid(Dash(Variant("Class", carClass: "Hypercar"), Variant("Again", carClass: "hypercar"))));

        DashVariant offGrid = Variant("Class", carClass: "Hypercar");
        offGrid.Changes.Pages = new() { ["p"] = new DashPageChanges { Widgets = [new DashWidget { Id = "gear", Type = "gear", Col = 10, Row = 0, ColSpan = 1, RowSpan = 1 }] } };
        Assert.False(DashLayoutValidator.IsValid(Dash(offGrid)));

        DashVariant twice = Variant("Class", carClass: "Hypercar");
        DashWidget gear = new() { Id = "gear", Type = "gear", Col = 0, Row = 0, ColSpan = 1, RowSpan = 1 };
        twice.Changes.Pages = new() { ["p"] = new DashPageChanges { Widgets = [gear, new DashWidget { Id = "gear", Type = "speed", Col = 1, Row = 0, ColSpan = 1, RowSpan = 1 }] } };
        Assert.False(DashLayoutValidator.IsValid(Dash(twice)), "an id twice in one version's page");
    }

    [Fact]
    public void Migration_TurnsAWholeCopyIntoItsChanges()
    {
        DashLayout before = FixtureDash();
        DashPage driving = DashVariantDiff.Detach(before.Pages[0]);
        driving.Widgets.RemoveAll(widget => widget.Id is "abs" or "spotter");
        driving.Widgets.Single(widget => widget.Id == "fuel").Type = "battery_bar";
        DashVariantLayout copy = new()
        {
            GridCols = before.GridCols,
            GridRows = before.GridRows,
            ColSizes = before.ColSizes,
            RowSizes = before.RowSizes,
            IdlePage = before.IdlePage,
            Pages = [driving, before.Pages[1]],
        };
        string json = JsonSerializer.Serialize(new { id = "race", name = "Race", gridCols = 12, gridRows = 9, colSizes = before.ColSizes, rowSizes = before.RowSizes, pages = before.Pages, idlePage = before.IdlePage, alerts = Array.Empty<object>(), variants = new[] { new { scope = new { carClass = "Hypercar" }, layout = copy } } });
        DashLayout dash = JsonSerializer.Deserialize<DashLayout>(json) ?? throw new InvalidOperationException();

        Assert.True(DashMigrations.Apply(dash));

        DashVariant hypercar = Assert.Single(dash.Variants ?? []);
        Assert.Null(hypercar.LegacyLayout);
        DashPageChanges changes = Assert.Single(hypercar.Changes.Pages ?? []).Value;
        Assert.Equal(["abs", "spotter"], changes.Removed);
        Assert.Equal(("fuel", "battery_bar"), (Assert.Single(changes.Widgets ?? []).Id, changes.Widgets?[0].Type));
        Assert.Null(hypercar.Changes.AddedPages);
        Assert.True(DashLayoutValidator.IsValid(dash));
        string saved = JsonSerializer.Serialize(dash);
        Assert.Contains("\"changes\"", saved);
        Assert.DoesNotContain("\"layout\"", saved);
        Assert.False(DashMigrations.Apply(dash));
    }

    [Fact]
    public void Migration_KeepsACopyOnAnotherGrid_AsPagesOfItsOwn()
    {
        DashLayout before = FixtureDash();
        DashVariantLayout copy = new()
        {
            GridCols = 24,
            GridRows = 18,
            Pages = [new DashPage { Id = "driving", Name = "Driving", Widgets = [new DashWidget { Id = "rpm", Type = "rpm_bar", Col = 0, Row = 0, ColSpan = 24, RowSpan = 2 }] }],
        };
        string json = JsonSerializer.Serialize(new { id = "race", name = "Race", gridCols = 12, gridRows = 9, colSizes = before.ColSizes, rowSizes = before.RowSizes, pages = before.Pages, alerts = Array.Empty<object>(), variants = new[] { new { scope = new { car = "Hypercar BMW" }, layout = copy } } });
        DashLayout dash = JsonSerializer.Deserialize<DashLayout>(json) ?? throw new InvalidOperationException();

        DashMigrations.Apply(dash);

        DashVariant bmw = Assert.Single(dash.Variants ?? []);
        Assert.Equal(["driving", "timing"], bmw.Changes.RemovedPages);
        DashPage own = Assert.Single(bmw.Changes.AddedPages ?? []);
        Assert.Equal(("rpm", 0, 12), (own.Widgets[0].Id, own.Widgets[0].Col, own.Widgets[0].ColSpan));
        Assert.True(DashLayoutValidator.IsValid(dash));
        Assert.Equal(["driving"], DashVariants.For(dash, "wheel", "LeMansUltimate", "Hypercar", "Hypercar BMW").Pages.Select(page => page.Id));
    }

    [Fact]
    public void NewIds_AreFreeAcrossTheDashAndItsVersions()
    {
        DashLayout dash = FixtureDash();
        DashVariant hypercar = (dash.Variants ?? [])[0];
        hypercar.Changes.Pages?["driving"].Widgets?.Add(new DashWidget { Id = "delta", Type = "delta", Col = 1, Row = 5, ColSpan = 2, RowSpan = 2 });
        hypercar.Changes.AddedPages = [new DashPage { Id = "page", Name = "Hypercar" }];

        Assert.True(DashLayoutEditor.TryAddWidgetAt(dash, "driving", "delta", 7, 5, out DashWidget? widget));
        Assert.Equal("delta-2", widget?.Id);
        Assert.Equal("page-2", DashLayoutEditor.AddPage(dash, "Page").Id);
        Assert.True(DashLayoutValidator.IsValid(dash));
    }

    [Fact]
    public void Update_ReachesAVersionsOwnPages_AndKeepsOnlyTheDifference()
    {
        DashLayout dash = FixtureDash();
        DashVariant bmw = (dash.Variants ?? [])[1];
        DashPage own = (bmw.Changes.AddedPages ?? throw new InvalidOperationException())[0];
        own.ShowIn = ["race", "wet"];

        Assert.True(DashPageModes.ForgetUnknownPicks(dash, []));

        Assert.Equal(["race"], bmw.Changes.AddedPages?[0].ShowIn);
        Assert.False(DashPageModes.ForgetUnknownPicks(dash, []));
    }

    [Fact]
    public void Update_DropsAVersionLeftWithNoChanges()
    {
        // The version only renamed the page; the dash takes the same name, so nothing differs any more.
        DashLayout dash = Dash(Variant("Hypercar", carClass: "Hypercar"));

        Assert.True(DashVariants.Update(dash, layout =>
        {
            layout.Pages[0].Name = "Hypercar";
            return true;
        }));

        Assert.Null(dash.Variants);
    }
}
