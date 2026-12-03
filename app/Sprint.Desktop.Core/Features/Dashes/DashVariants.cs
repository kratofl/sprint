using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sprint.Desktop.Features.Dashes;

/// <summary>
/// Where a <see cref="DashVariant"/> applies, as the designer's scope picks it: a device, a game,
/// a class, a car, or several of them. A null level matches anything; at least one is set.
/// </summary>
public sealed class DashVariantScope
{
    [JsonPropertyName("device")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Device { get; set; }

    /// <summary>The game as telemetry names it ("LeMansUltimate").</summary>
    [JsonPropertyName("game")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Game { get; set; }

    /// <summary>A class as <c>CarNames.ClassOf</c> spells it ("Hypercar").</summary>
    [JsonPropertyName("carClass")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? CarClass { get; set; }

    /// <summary>A car's name ("Hypercar BMW").</summary>
    [JsonPropertyName("car")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Car { get; set; }
}

/// <summary>
/// A variant as Sprint saved it before versions kept only their changes: a whole copy of what the
/// designer draws. Read only so <see cref="DashVariants.ConvertLegacy"/> can turn it into changes; never written.
/// </summary>
public sealed class DashVariantLayout
{
    [JsonPropertyName("gridCols")]
    public int GridCols { get; set; }

    [JsonPropertyName("gridRows")]
    public int GridRows { get; set; }

    [JsonPropertyName("colSizes")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<double>? ColSizes { get; set; }

    [JsonPropertyName("rowSizes")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<double>? RowSizes { get; set; }

    [JsonPropertyName("idlePage")]
    public DashPage? IdlePage { get; set; }

    [JsonPropertyName("pages")]
    public List<DashPage> Pages { get; set; } = [];

    /// <summary>The lap review and the pit limiter, which the host keeps as the designer wrote them.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

/// <summary>
/// What a version changes on one page it inherits, by item id (<see cref="DashVariantDiff"/>):
/// the ids it removed, the widgets and groups it changed or added (whole), the item order when it
/// differs, and the page's settings that differ. Null is "no change"; an empty <see cref="ShowIn"/>
/// is every session, a <see cref="Jump"/> of <c>never</c> no jump.
/// </summary>
public sealed class DashPageChanges
{
    /// <summary>The <see cref="Jump"/> that turns the inherited page's jump off.</summary>
    public const string NoJump = "never";

    [JsonPropertyName("removed")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? Removed { get; set; }

    [JsonPropertyName("widgets")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<DashWidget>? Widgets { get; set; }

    [JsonPropertyName("groups")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<DashWidgetGroup>? Groups { get; set; }

    /// <summary>Every widget and group id of the page in the order it shows them, when that differs.</summary>
    [JsonPropertyName("order")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? Order { get; set; }

    [JsonPropertyName("name")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Name { get; set; }

    [JsonPropertyName("showIn")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? ShowIn { get; set; }

    /// <summary><c>outLap</c>, <c>flyingLap</c> or <see cref="NoJump"/>.</summary>
    [JsonPropertyName("jump")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Jump { get; set; }

    [JsonIgnore]
    public bool IsEmpty => this.Removed is null && this.Widgets is null && this.Groups is null && this.Order is null
        && this.Name is null && this.ShowIn is null && this.Jump is null;
}

/// <summary>
/// What a version changes of what its scope inherits (<see cref="DashVariantDiff"/>): page changes
/// by page id (the idle page's too), pages it added (whole) or removed, the page order when it
/// differs and an idle page of its own (whole). Its lap review and pit limiter, when they differ,
/// sit whole in <see cref="ExtensionData"/> (<c>lapReview</c>, <c>pitLimiter</c>; null: none), as
/// the dash keeps them. Never the grid: a version always draws on its dash's.
/// </summary>
public sealed class DashVariantChanges
{
    [JsonPropertyName("pages")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, DashPageChanges>? Pages { get; set; }

    [JsonPropertyName("addedPages")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<DashPage>? AddedPages { get; set; }

    [JsonPropertyName("removedPages")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? RemovedPages { get; set; }

    [JsonPropertyName("pageOrder")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? PageOrder { get; set; }

    [JsonPropertyName("idlePage")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DashPage? IdlePage { get; set; }

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }

    [JsonIgnore]
    public bool IsEmpty => this.Pages is null && this.AddedPages is null && this.RemovedPages is null && this.PageOrder is null
        && this.IdlePage is null && !DashVariantDiff.WholeKeys.Any(key => this.ExtensionData?.ContainsKey(key) == true);
}

/// <summary>One version of a dash: what it changes in its <see cref="Scope"/>.</summary>
public sealed class DashVariant
{
    [JsonPropertyName("scope")]
    public DashVariantScope Scope { get; set; } = new();

    [JsonPropertyName("changes")]
    public DashVariantChanges Changes { get; set; } = new();

    /// <summary>The whole copy an older Sprint saved instead of <see cref="Changes"/>; read only, never written.</summary>
    [JsonPropertyName("layout")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DashVariantLayout? LegacyLayout { get; set; }
}

/// <summary>
/// A dash's versions per scope. The device's dash rules pick which dash a screen shows; then every
/// version of it matching the device and car is laid on the dash (<see cref="For"/>), least
/// specific first: a game's, then a class's, then a car's, and at the same level one for every
/// device before one for this device. A version keeps only what it changes
/// (<see cref="DashVariantDiff"/>), so a change to the dash shows up in its versions too. A version
/// keeps the dash's name, category, screen, grid, alerts and theme. The designer makes one on the
/// first edit in a scope that had none, so picking a scope alone changes nothing.
/// </summary>
public static class DashVariants
{
    /// <summary>The most a dash keeps; far more than a garage of cars needs.</summary>
    public const int MaxVariants = 64;

    public const int MaxValueLength = 120;

    /// <summary>
    /// What <paramref name="dash"/> shows on <paramref name="deviceId"/> in this game, class and
    /// car: the dash with every matching version laid on. Never with its variants: only what is drawn.
    /// </summary>
    public static DashLayout For(DashLayout dash, string deviceId, string game, string? carClass, string car)
    {
        ArgumentNullException.ThrowIfNull(dash);
        List<DashVariant> chain = Chain(dash, scope => Matches(scope.Device, deviceId) && Matches(scope.Game, game) && Matches(scope.CarClass, carClass) && Matches(scope.Car, car));
        if (chain.Count > 0)
        {
            return Lay(dash, chain, own: null).Shown;
        }

        // Without its variants: a scene carries the dash it draws, not every version of it.
        if (dash.Variants is not { Count: > 0 })
        {
            return dash;
        }

        DashLayout itself = dash.WithAlerts(dash.Alerts);
        itself.Variants = null;
        return itself;
    }

    /// <summary>
    /// The dash as <paramref name="variant"/>'s scope shows it in the designer: with every version
    /// covering that scope laid on, the variant last. A copy with no variants of its own, for
    /// drawing and checking, never for saving.
    /// </summary>
    public static DashLayout Shown(DashLayout dash, DashVariant variant) => View(dash, variant).Shown;

    /// <summary>The widgets <paramref name="variant"/> leaves out of its scope because they don't fit, where they want to be.</summary>
    public static IReadOnlyList<DashVariantConflict> Conflicts(DashLayout dash, DashVariant variant) => View(dash, variant).Conflicts;

    /// <summary>What <paramref name="variant"/>'s scope shows without it: the dash with the broader versions laid on.</summary>
    public static DashLayout Inherited(DashLayout dash, DashVariant variant)
    {
        ArgumentNullException.ThrowIfNull(dash);
        ArgumentNullException.ThrowIfNull(variant);
        List<DashVariant> chain = Chain(dash, scope => Covers(scope, variant.Scope));
        chain.Remove(variant);
        return Lay(dash, chain, own: null).Shown;
    }

    private static DashVariantDiff.Applied View(DashLayout dash, DashVariant variant)
    {
        ArgumentNullException.ThrowIfNull(dash);
        ArgumentNullException.ThrowIfNull(variant);
        List<DashVariant> chain = Chain(dash, scope => Covers(scope, variant.Scope));
        if (!chain.Contains(variant))
        {
            chain.Add(variant);
        }

        return Lay(dash, chain, variant);
    }

    /// <summary>The dash with <paramref name="chain"/> laid on in order; the conflicts are <paramref name="own"/>'s step's.</summary>
    private static DashVariantDiff.Applied Lay(DashLayout dash, List<DashVariant> chain, DashVariant? own)
    {
        DashLayout shown = dash.WithAlerts(dash.Alerts);
        shown.Variants = null;
        IReadOnlyList<DashVariantConflict> conflicts = [];
        foreach (DashVariant variant in chain)
        {
            DashVariantDiff.Applied applied = DashVariantDiff.Apply(shown, variant.Changes);
            shown = applied.Shown;
            if (ReferenceEquals(variant, own))
            {
                conflicts = applied.Conflicts;
            }
        }

        return new DashVariantDiff.Applied(shown, conflicts);
    }

    /// <summary>The variants whose scope passes <paramref name="applies"/>, least specific first; at the same rank, as listed.</summary>
    private static List<DashVariant> Chain(DashLayout dash, Func<DashVariantScope, bool> applies) =>
        (dash.Variants ?? []).Where(variant => applies(variant.Scope)).OrderBy(variant => Rank(variant.Scope)).ToList();

    /// <summary>Whether a version for <paramref name="wide"/> applies where <paramref name="narrow"/> is picked: every level it names is picked the same.</summary>
    private static bool Covers(DashVariantScope wide, DashVariantScope narrow) =>
        Named(wide.Device, narrow.Device) && Named(wide.Game, narrow.Game) && Named(wide.CarClass, narrow.CarClass) && Named(wide.Car, narrow.Car);

    private static bool Named(string? wide, string? narrow) =>
        wide is null || (narrow is not null && string.Equals(wide.Trim(), narrow.Trim(), StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Whether a dash's variants are sound: at most <see cref="MaxVariants"/>, each with at least
    /// one level of 1 to <see cref="MaxValueLength"/> characters, no scope twice, changes with no
    /// hole in them, and each scope a valid dash as shown (<see cref="DashLayoutValidator"/>).
    /// </summary>
    public static bool AreValid(DashLayout dash)
    {
        ArgumentNullException.ThrowIfNull(dash);
        if (dash.Variants is not { } variants)
        {
            return true;
        }

        if (variants.Count > MaxVariants)
        {
            return false;
        }

        HashSet<string> seen = new(StringComparer.OrdinalIgnoreCase);
        foreach (DashVariant variant in variants)
        {
            if (variant?.Scope is not { } scope || variant.Changes is not { } changes || !DashVariantDiff.IsWhole(changes))
            {
                return false;
            }

            string?[] levels = [scope.Device, scope.Game, scope.CarClass, scope.Car];
            if (levels.All(level => level is null) || levels.Any(level => level is not null && (level.Trim().Length == 0 || level.Length > MaxValueLength)))
            {
                return false;
            }

            if (!seen.Add(string.Join('\u001f', levels.Select(level => level?.Trim() ?? ""))))
            {
                return false;
            }
        }

        return variants.All(variant => DashLayoutValidator.IsValid(Shown(dash, variant)));
    }

    /// <summary>
    /// Runs <paramref name="change"/> on the dash and on what each version shows, then keeps each
    /// version as the difference between what it now inherits and its changed copy: the way a
    /// migration, a refit or a cleanup reaches a version's own widgets. Each copy is taken before
    /// the dash changes, so the version's own widgets go through the change from where they were.
    /// A widget a version left out for not fitting stays out without being removed. True when the
    /// dash or any version changed.
    /// </summary>
    public static bool Update(DashLayout dash, Func<DashLayout, bool> change)
    {
        ArgumentNullException.ThrowIfNull(dash);
        ArgumentNullException.ThrowIfNull(change);
        if (dash.Variants is { } all && all.Any(variant => variant?.Scope is null || variant.Changes is null || !DashVariantDiff.IsWhole(variant.Changes)))
        {
            // Not sound: the validator turns the dash away, so only the dash itself changes.
            return change(dash);
        }

        List<DashVariant> variants = Chain(dash, _ => true);
        List<(DashVariant Variant, DashLayout Shown, IReadOnlyList<DashVariantConflict> Conflicts)> copies = variants
            .Select(variant =>
            {
                DashVariantDiff.Applied view = View(dash, variant);
                return (variant, DashVariantDiff.Detach(view.Shown), view.Conflicts);
            })
            .ToList();

        bool changed = change(dash);
        foreach ((DashVariant variant, DashLayout shown, IReadOnlyList<DashVariantConflict> conflicts) in copies)
        {
            change(shown);
            DashVariantChanges next = DashVariantDiff.Diff(Inherited(dash, variant), shown, conflicts);
            if (!DashVariantDiff.Same(variant.Changes, next))
            {
                variant.Changes = next;
                changed = true;
            }
        }

        // A version left with no changes goes, as the designer drops one (designer/variants.ts). One an
        // older Sprint saved as a whole copy has no changes until ConvertLegacy turns it into them.
        if (dash.Variants is { } kept && kept.RemoveAll(variant => variant.LegacyLayout is null && variant.Changes.IsEmpty) > 0)
        {
            dash.Variants = kept.Count > 0 ? kept : null;
            changed = true;
        }

        return changed;
    }

    /// <summary>
    /// Turns every variant an older Sprint saved as a whole copy into its changes against what it
    /// inherits, broader ones first. The copy goes through <paramref name="migrate"/> first, so it
    /// sits on the fixed grid like its dash (which must already be migrated). A copy still on
    /// another grid is moved onto the dash's (<see cref="DashLayoutEditor.RefitLayoutToGrid"/>)
    /// and keeps all its pages as its own, removed and added whole. True when any was converted.
    /// </summary>
    public static bool ConvertLegacy(DashLayout dash, Func<DashLayout, bool> migrate)
    {
        ArgumentNullException.ThrowIfNull(dash);
        ArgumentNullException.ThrowIfNull(migrate);
        bool converted = false;
        foreach (DashVariant variant in Chain(dash, _ => true))
        {
            if (variant.LegacyLayout is not { } legacy)
            {
                continue;
            }

            DashLayout copy = DashVariantDiff.Detach(dash);
            copy.Variants = null;
            copy.LegacyZoned = null;
            copy.GridCols = legacy.GridCols;
            copy.GridRows = legacy.GridRows;
            copy.ColSizes = legacy.ColSizes;
            copy.RowSizes = legacy.RowSizes;
            copy.IdlePage = legacy.IdlePage;
            copy.Pages = legacy.Pages;
            copy.ExtensionData = legacy.ExtensionData;
            migrate(copy);

            variant.LegacyLayout = null;
            variant.Changes = new DashVariantChanges();
            DashLayout inherited = Inherited(dash, variant);
            bool sameGrid = copy.GridCols == dash.GridCols && copy.GridRows == dash.GridRows
                && SameSizes(copy.ColSizes, dash.ColSizes) && SameSizes(copy.RowSizes, dash.RowSizes);
            if (!sameGrid)
            {
                DashLayoutEditor.RefitLayoutToGrid(copy, dash.GridCols, dash.GridRows);
            }

            variant.Changes = sameGrid ? DashVariantDiff.Diff(inherited, copy, []) : DashVariantDiff.Replace(inherited, copy);
            converted = true;
        }

        return converted;
    }

    private static bool SameSizes(List<double>? first, List<double>? second) =>
        first is null ? second is null : second is not null && first.SequenceEqual(second);

    /// <summary>Every page id the dash or a version of it uses: a new page takes none of them.</summary>
    public static bool PageIdInUse(DashLayout dash, string pageId)
    {
        ArgumentNullException.ThrowIfNull(dash);
        return (dash.Variants ?? []).Any(variant =>
            variant.Changes.Pages?.ContainsKey(pageId) == true
            || variant.Changes.RemovedPages?.Contains(pageId) == true
            || variant.Changes.AddedPages?.Any(page => page.Id == pageId) == true
            || variant.Changes.IdlePage?.Id == pageId);
    }

    /// <summary>Whether a version of the dash uses <paramref name="id"/> for a widget or group on page <paramref name="pageId"/>: a new one in the dash takes none of them.</summary>
    public static bool ItemIdInUse(DashLayout dash, string pageId, string id)
    {
        ArgumentNullException.ThrowIfNull(dash);
        bool Holds(DashPage page) => page.Id == pageId && (page.Widgets.Any(widget => widget.Id == id) || page.Groups.Any(group => group.Id == id));
        return (dash.Variants ?? []).Any(variant =>
            (variant.Changes.Pages?.TryGetValue(pageId, out DashPageChanges? page) == true
                && ((page.Removed?.Contains(id) ?? false) || (page.Widgets?.Any(widget => widget.Id == id) ?? false) || (page.Groups?.Any(group => group.Id == id) ?? false)))
            || (variant.Changes.AddedPages?.Any(Holds) ?? false)
            || (variant.Changes.IdlePage is { } idle && Holds(idle)));
    }

    // A car before its class before its game; at the same level, one for a device first, then the one naming more levels.
    private static int Rank(DashVariantScope scope)
    {
        int level = scope.Car is not null ? 3 : scope.CarClass is not null ? 2 : scope.Game is not null ? 1 : 0;
        int named = new[] { scope.Game, scope.CarClass, scope.Car }.Count(value => value is not null);
        return level * 100 + (scope.Device is not null ? 10 : 0) + named + 1;
    }

    private static bool Matches(string? scope, string? current) =>
        scope is null || (current is not null && current.Length > 0 && string.Equals(scope.Trim(), current.Trim(), StringComparison.OrdinalIgnoreCase));
}
