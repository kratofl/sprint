using System.Text.Json;
using Sprint.Desktop.Features.Dashes;
using Sprint.Desktop.Runtime;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// Dash files carry their format and the Sprint that wrote them. A newer Sprint's file is left alone
/// and named with the version to update to; a dash travels as a file of its own (export, import).
/// </summary>
public sealed class DashFileFormatTests
{
    private static readonly string FromTheFuture = $$"""{"id":"default","name":"Endurance","format":{{DashFileFormat.Current + 1}},"savedBy":"9.1.0","whatever":{"comes":"next"} }""";

    [Fact]
    public void ADashFromANewerSprint_IsLeftAsItIs_AndNamesTheSprintToUpdateTo()
    {
        string dataRoot = TestEnv.NewTempDataRoot();
        try
        {
            string layouts = Path.Combine(dataRoot, "dash-layouts");
            Directory.CreateDirectory(layouts);
            string file = Path.Combine(layouts, "default.json");
            File.WriteAllText(file, FromTheFuture);

            DesktopRuntime runtime = new(dataRoot, TestEnv.PresetRoot);

            IncompatibleDash newer = Assert.Single(runtime.IncompatibleDashes);
            Assert.Equal(("default", "Endurance", "9.1.0"), (newer.Id, newer.Name, newer.SavedBy));
            Assert.Contains("Update Sprint to 9.1.0 or newer", DashFileFormat.UpdateHint(newer));
            Assert.DoesNotContain(runtime.DashLayouts, layout => layout.Id == "default");
            // The shipped default preset never lands on its id: the file is still the newer Sprint's.
            Assert.Equal(FromTheFuture, File.ReadAllText(file));
        }
        finally
        {
            Directory.Delete(dataRoot, recursive: true);
        }
    }

    [Fact]
    public void ADashSaved_CarriesItsFormatAndTheSprintThatWroteIt()
    {
        string dataRoot = TestEnv.NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, TestEnv.PresetRoot);
            DashLayout dash = runtime.DashLayouts[0];

            using JsonDocument file = JsonDocument.Parse(File.ReadAllText(Path.Combine(dataRoot, "dash-layouts", $"{dash.Id}.json")));
            Assert.Equal(DashFileFormat.Current, file.RootElement.GetProperty("format").GetInt32());
            Assert.Equal(BuildInfo.Version, file.RootElement.GetProperty("savedBy").GetString());
        }
        finally
        {
            Directory.Delete(dataRoot, recursive: true);
        }
    }

    [Fact]
    public void AnExportedDash_ImportsAsADashOfItsOwn()
    {
        string dataRoot = TestEnv.NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, TestEnv.PresetRoot);
            DashLayout source = runtime.DashLayouts[0];
            int before = runtime.DashLayouts.Count;

            DashImportResult imported = runtime.ImportDash(runtime.DashFile(source));

            DashLayout copy = Assert.IsType<DashLayout>(imported.Dash);
            Assert.Null(imported.Error);
            Assert.NotEqual(source.Id, copy.Id);
            Assert.Equal(source.Name, copy.Name);
            Assert.Equal(before + 1, runtime.DashLayouts.Count);
            Assert.True(File.Exists(Path.Combine(dataRoot, "dash-layouts", $"{copy.Id}.json")));
        }
        finally
        {
            Directory.Delete(dataRoot, recursive: true);
        }
    }

    [Fact]
    public void Import_TurnsAwayANewerSprintsDash_AndAnythingThatIsNoDash()
    {
        string dataRoot = TestEnv.NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, TestEnv.PresetRoot);
            int before = runtime.DashLayouts.Count;

            Assert.Equal("\"Endurance\" was saved by Sprint 9.1.0. Update Sprint to 9.1.0 or newer to open it.", runtime.ImportDash(FromTheFuture).Error);
            Assert.Equal("That file is not a Sprint dash.", runtime.ImportDash("not json").Error);
            Assert.Equal("That file is not a Sprint dash.", runtime.ImportDash("[1, 2]").Error);
            Assert.Equal(before, runtime.DashLayouts.Count);
        }
        finally
        {
            Directory.Delete(dataRoot, recursive: true);
        }
    }
}
