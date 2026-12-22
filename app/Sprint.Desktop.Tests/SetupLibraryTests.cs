using System.IO.Compression;
using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Setup;
using Sprint.Games.LeMansUltimate.Setups;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The Setups pages' reading of the game's setups: how a value reads and where it sits, what
/// a setup's name says, and the versions kept when the game overwrites a file. Fixtures live
/// in a temp folder; the game's own directory is never read.
/// </summary>
public sealed class SetupLibraryTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "sprint-setup-library-" + Guid.NewGuid().ToString("N"));

    public SetupLibraryTests() => Directory.CreateDirectory(this._root);

    public void Dispose()
    {
        try
        {
            Directory.Delete(this._root, recursive: true);
        }
        catch (IOException)
        {
            // Best-effort temp cleanup; a locked file must not fail the test run.
        }
    }

    /// <summary>Lines shaped like the ones Le Mans Ultimate writes: an index, then the value it reads as.</summary>
    private static string Svm(int frontCamber, string camber) => $"""
        VehicleClassSetting="Hypercar Porsche_963 WEC2024"
        UpgradeSetting=(924,0,0,0)
        //Note: settings commented out if using the default

        [GENERAL]
        Notes=""
        CGHeightSetting=0//Non-adjustable
        FuelCapacitySetting=0//17.0L (5.1 laps)

        [REARWING]
        RWSetting=11//P12

        [SUSPENSION]
        FrontAntiSwaySetting=1//P1
        Front3rdSlowBumpSetting=5//6
        LeftCasterSetting=0//N/V

        [CONTROLS]
        RearBrakeSetting=18//51.9:48.1

        [FRONTLEFT]
        CamberSetting={frontCamber}//{camber}
        PressureSetting=0//131 kPa
        FastReboundSetting=3//4

        [BASIC]
        Downforce=0.500000
        """;

    [Fact]
    public void A_value_reads_as_the_game_wrote_it_on_the_tab_it_belongs_to()
    {
        this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        LmuSetupRepository repository = new(Path.Combine(this._root, "game"));
        GameSetupSnapshot read = repository.Read(Assert.Single(repository.ListSetups()))!;

        List<GameSetupReading> readings = [.. read.Values.Select(repository.Describe).OfType<GameSetupReading>()];

        // Headers, notes, the BASIC sliders and settings the car cannot change ("N/V" is the
        // German game's "N/A") are not values the driver sets.
        Assert.Equal(
            [
                (SetupTab.Power, "Fuel and energy", "Fuel", "17.0L (5.1 laps)", 0),
                (SetupTab.ChassisAndAero, "Aero", "Rear wing", "P12", 11),
                (SetupTab.Suspension, "Front", "Anti-roll bar", "P1", 1),
                (SetupTab.Dampers, "Front", "Third slow bump", "6", 5),
                (SetupTab.WheelsAndBrakes, "Brakes", "Brake bias", "51.9:48.1", 18),
                (SetupTab.Suspension, "Front left", "Camber", "-1.0 deg", 30),
                (SetupTab.WheelsAndBrakes, "Front left", "Tyre pressure", "131 kPa", 0),
                (SetupTab.Dampers, "Front left", "Fast rebound", "4", 3),
            ],
            readings.Select(reading => (reading.Tab, reading.Group, reading.Label, reading.Display, reading.Step ?? -1)));
    }

    [Theory]
    [InlineData("Hypercar Porsche_963 WEC2024", "Porsche 963", "Hypercar", "WEC 2024")]
    [InlineData("ELMS2025 LMP2_ELMS Oreca_07", "Oreca 07", "LMP2 ELMS", "ELMS 2025")]
    [InlineData("BMW_M4_LMGT3 GT3 WEC2026", "BMW M4 LMGT3", "GT3", "WEC 2026")]
    public void A_vehicle_descriptor_splits_into_car_class_and_season(string descriptor, string car, string carClass, string season)
    {
        Assert.Equal(new GameSetupVehicle(car, carClass, season), new LmuSetupRepository(this._root).DescribeVehicle(descriptor));
    }

    [Theory]
    [InlineData("bA2_963_BAHE_E_Q_V2_0_0", SetupCategory.Quali, SetupConditions.Dry, SetupStyle.Esport, "2.0.0")]
    [InlineData("bA2_911_GT3_R_SPA_W_R_V1_1_0", SetupCategory.Race, SetupConditions.Wet, null, "1.1.0")]
    [InlineData("bA_963_SPA_S_R06", SetupCategory.Race, SetupConditions.Dry, SetupStyle.Safe, "6")]
    public void A_bealien_name_says_its_category_conditions_style_and_version(string name, SetupCategory category, SetupConditions conditions, SetupStyle? style, string? version)
    {
        Assert.Equal(new SetupNameParts(category, conditions, style, version), SetupNaming.Read(name));
    }

    [Theory]
    [InlineData("Low drag")]
    [InlineData("Race wet")]
    [InlineData("Quali v3")]
    public void A_name_of_the_drivers_own_says_nothing(string name)
    {
        Assert.Equal(new SetupNameParts(null, null, null, null), SetupNaming.Read(name));
    }

    [Fact]
    public void A_file_the_game_overwrote_keeps_its_old_version()
    {
        string path = this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();

        SetupListItem first = Assert.Single(library.List());
        Assert.Equal(1, first.Versions);
        Assert.Equal("Porsche 963", first.Car);
        Assert.Equal(("HYP", "Porsche", "BE"), (first.ClassTag, first.Make, first.Country));

        File.WriteAllText(path, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));

        SetupSheet now = library.Sheet(first.Id)!;
        Assert.Equal(2, now.Setup.Versions);
        Assert.Equal("-1.2 deg", Camber(now));
        Assert.Equal([true, false], now.Versions.Select(version => version.IsCurrent));

        SetupSheet before = library.Sheet(first.Id, now.Versions[1].Id)!;
        Assert.Equal("-1.0 deg", Camber(before));

        // A new library over the same store still knows the old version.
        Assert.Equal(2, Assert.Single(this.Library().List()).Versions);
    }

    [Fact]
    public void A_restart_reads_only_the_setups_the_game_changed()
    {
        string changed = this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        this.Write("Spa", "Quali", Svm(31, "-0.9 deg"), new DateTime(2026, 10, 27, 9, 0, 0, DateTimeKind.Utc));
        IReadOnlyList<SetupListItem> before = this.Library(indexed: true).List();

        File.WriteAllText(changed, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(changed, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        CountingRepository repository = new(new LmuSetupRepository(Path.Combine(this._root, "game")));
        SetupLibrary restarted = this.Library(indexed: true, repository: repository);

        IReadOnlyList<SetupListItem> after = restarted.List();

        Assert.Equal(1, repository.Reads);
        Assert.Equal([("Race v3", 2), ("Quali", 1)], after.Select(setup => (setup.Name, setup.Versions)));
        Assert.Equal(before[1], after[1]);
        // The unchanged setup's values and the changed one's old version come from the stored versions.
        Assert.Equal("-0.9 deg", Camber(restarted.Sheet(after[1].Id)!));
        SetupSheet now = restarted.Sheet(after[0].Id)!;
        Assert.Equal("-1.0 deg", Camber(restarted.Sheet(after[0].Id, now.Versions[1].Id)!));
        Assert.Equal(1, repository.Reads);
    }

    [Fact]
    public void Only_a_look_that_finds_a_change_moves_the_revision()
    {
        string path = this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        library.List();
        long seen = library.Revision;

        library.Look();
        Assert.Equal(seen, library.Revision);

        File.WriteAllText(path, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        library.Look();
        Assert.Equal(seen + 1, library.Revision);
    }

    [Fact]
    public void A_setup_saved_in_the_game_is_seen_without_asking()
    {
        this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        library.List();
        long seen = library.Revision;
        using SetupWatcher watcher = new(library, settle: TimeSpan.FromMilliseconds(50));
        watcher.Follow();

        this.Write("Spa", "Quali", Svm(31, "-0.9 deg"), new DateTime(2026, 10, 29, 9, 0, 0, DateTimeKind.Utc));
        // Waits on this thread rather than awaiting: while this test awaited, Rgb565Tests'
        // per-thread allocation check failed now and then on xUnit's shared worker threads.
        bool looked = SpinWait.SpinUntil(() => library.Revision != seen, TimeSpan.FromSeconds(10));

        Assert.True(looked, "the watcher never looked at the folder");
        Assert.Equal(["Quali", "Race v3"], library.List().Select(setup => setup.Name));
    }

    [Fact]
    public void A_setup_whose_stored_values_are_gone_is_read_from_the_game_again()
    {
        this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        this.Library(indexed: true).List();
        foreach (string stored in Directory.EnumerateFiles(Path.Combine(this._root, "versions")))
        {
            File.Delete(stored);
        }

        SetupLibrary restarted = this.Library(indexed: true);
        SetupListItem setup = Assert.Single(restarted.List());

        Assert.Equal("-1.0 deg", Camber(restarted.Sheet(setup.Id)!));
    }

    [Fact]
    public void An_unreadable_index_is_rebuilt_from_the_stored_versions()
    {
        string path = this.Write("Spa", "Race v3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library(indexed: true);
        library.List();
        File.WriteAllText(path, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        library.List();
        File.WriteAllText(Path.Combine(this._root, "setup-index.json"), "{ not an index");

        SetupLibrary rebuilt = this.Library(indexed: true);
        SetupListItem setup = Assert.Single(rebuilt.List());

        Assert.Equal(2, setup.Versions);
        SetupSheet now = rebuilt.Sheet(setup.Id)!;
        Assert.Equal(["-1.2 deg", "-1.0 deg"], now.Versions.Select(version => Camber(rebuilt.Sheet(setup.Id, version.Id)!)));
    }

    [Fact]
    public void Saving_the_same_contents_again_is_not_a_new_version()
    {
        string path = this.Write("Spa", "Quali", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        Assert.Single(library.List());

        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 29, 9, 0, 0, DateTimeKind.Utc));

        Assert.Equal(1, Assert.Single(library.List()).Versions);
    }

    [Fact]
    public void A_drivers_tag_replaces_what_the_name_says_until_taken_off()
    {
        this.Write("Spa", "bA2_963_SPA_S_R_V2_0_0", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library(withTags: true);
        string id = Assert.Single(library.List()).Id;

        Assert.True(library.Tag(id, new SetupTag(SetupCategory.Quali, null, null), out _));

        // The tag replaces the name's as a whole: the name's "Dry" and "Safe" do not stay beside it.
        SetupListItem tagged = Assert.Single(this.Library(withTags: true).List());
        Assert.Equal((SetupCategory.Quali, (SetupConditions?)null, (SetupStyle?)null, true), (tagged.Category, tagged.Conditions, tagged.Style, tagged.TaggedByDriver));

        // Unticking all says "none": the name's tags stay hidden.
        Assert.True(library.Tag(id, new SetupTag(null, null, null), out _));
        SetupListItem neither = Assert.Single(library.List());
        Assert.Equal(((SetupCategory?)null, (SetupStyle?)null, true), (neither.Category, neither.Style, neither.TaggedByDriver));

        // Taking the tag off lets the name speak again.
        Assert.True(library.Tag(id, null, out _));
        SetupListItem named = Assert.Single(library.List());
        Assert.Equal((SetupCategory.Race, SetupConditions.Dry, SetupStyle.Safe, false), (named.Category, named.Conditions, named.Style, named.TaggedByDriver));

        Assert.False(library.Tag("file-missing", new SetupTag(SetupCategory.Race, null, null), out string error));
        Assert.Equal("setup not found", error);
    }

    [Fact]
    public void Tags_that_cannot_be_opened_are_never_written_over()
    {
        this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        string id = Assert.Single(this.Library().List()).Id;
        Assert.True(this.Library(withTags: true).Tag(id, new SetupTag(SetupCategory.Race, null, null), out _));

        SetupLibrary library = this.Library(withTags: true);
        using (new FileStream(Path.Combine(this._root, "setup-tags.json"), FileMode.Open, FileAccess.Read, FileShare.None))
        {
            Assert.False(library.Tag(id, new SetupTag(null, SetupConditions.Wet, null), out string error));
            Assert.Equal("the setup tags could not be saved", error);
        }

        // Once the file opens again, the earlier tag is still there.
        SetupListItem setup = Assert.Single(library.List());
        Assert.Equal((SetupCategory.Race, (SetupConditions?)null), (setup.Category, setup.Conditions));
    }

    [Fact]
    public void An_elms_car_and_a_layout_folder_are_told_apart()
    {
        string elms = Svm(30, "-1.0 deg").Replace("Hypercar Porsche_963 WEC2024", "ELMS2025 LMP2_ELMS Oreca_07", StringComparison.Ordinal);
        string wec = Svm(30, "-1.0 deg").Replace("Hypercar Porsche_963 WEC2024", "LMP2 Oreca_07 WEC2025", StringComparison.Ordinal);
        this.Write("Silverstone_National", "ELMS", elms, new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        this.Write("Silverstone", "WEC", wec, new DateTime(2026, 10, 27, 9, 0, 0, DateTimeKind.Utc));

        IReadOnlyList<SetupListItem> setups = this.Library().List();

        Assert.Equal(
            [("LMP2 ELMS", "silverstone", "National"), ("LMP2", "silverstone", "Grand Prix")],
            setups.Select(setup => (setup.ClassTag, setup.CircuitId, setup.Layout)));
    }

    [Fact]
    public void An_exported_version_is_the_file_the_game_wrote_byte_for_byte()
    {
        // A BOM, CRLF line ends, a header comment and a non-ASCII readable value: everything a
        // rewrite would be tempted to normalise.
        string first = "﻿" + Svm(30, "-1.0 deg").ReplaceLineEndings("\r\n").Replace("[GENERAL]", "// Garage notes: wet, 12°C\r\n[GENERAL]", StringComparison.Ordinal);
        string path = this.Write("Spa", "Race v3", first, new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        byte[] original = File.ReadAllBytes(path);
        SetupLibrary library = this.Library();
        string id = Assert.Single(library.List()).Id;

        File.WriteAllText(path, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        SetupSheet now = library.Sheet(id)!;
        string before = now.Versions[1].Id;

        // The older version exports as the game wrote it then, not as the file reads now.
        SetupFile exported = library.ExportFile(id, before, out string error)!;
        Assert.Equal("", error);
        Assert.Equal("Race v3.svm", exported.FileName);
        Assert.Equal(original, exported.Contents);
        Assert.Null(library.Sheet(id, before)!.ExportUnavailable);

        // Read back, it holds the template's values, index for index: nothing changed.
        string exportedFolder = Path.Combine(this._root, "exported", "Spa");
        Directory.CreateDirectory(exportedFolder);
        File.WriteAllBytes(Path.Combine(exportedFolder, exported.FileName), exported.Contents);
        LmuSetupRepository readBack = new(Path.Combine(this._root, "exported"));
        GameSetupSnapshot parsed = readBack.Read(Assert.Single(readBack.ListSetups()))!;
        Assert.Equal(
            ValuesOf(library.Sheet(id, before)!),
            [.. parsed.Values.Select(readBack.Describe).OfType<GameSetupReading>().Select(reading => (reading.Section, reading.Key, reading.Step))]);

        // The two versions differ in the one value the game changed, and the export keeps the old one.
        Assert.Equal(
            [("FRONTLEFT", "CamberSetting", (int?)30)],
            ValuesOf(library.Sheet(id, before)!).Except(ValuesOf(now)));
    }

    [Fact]
    public void A_version_seen_before_files_were_kept_cannot_be_exported_and_says_why()
    {
        string path = this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        string current = this.Write("Monza", "Low drag", Svm(20, "-2.0 deg"), new DateTime(2026, 10, 27, 9, 0, 0, DateTimeKind.Utc));
        this.CaptureWithoutFiles();

        // The game overwrites one; the other still holds what an older Sprint captured.
        File.WriteAllText(path, Svm(28, "-1.2 deg"));
        File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 30, 19, 12, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        SetupListItem race = library.List().Single(setup => setup.Name == "Race");
        SetupSheet now = library.Sheet(race.Id)!;
        string old = now.Versions[1].Id;

        Assert.Null(now.ExportUnavailable);
        Assert.Equal(SetupLibrary.NoOriginal, library.Sheet(race.Id, old)!.ExportUnavailable);
        Assert.Null(library.ExportFile(race.Id, old, out string error));
        Assert.Equal(SetupLibrary.NoOriginal, error);

        // A file still holding a version captured without its file gives that version its file.
        SetupListItem lowDrag = library.List().Single(setup => setup.Name == "Low drag");
        Assert.Equal(File.ReadAllBytes(current), library.ExportFile(lowDrag.Id, null, out _)!.Contents);
        Assert.NotNull(this.Library().ExportFile(lowDrag.Id, null, out _));

        Assert.Null(library.ExportFile("file-missing", null, out string missing));
        Assert.Equal("That setup is no longer here.", missing);
    }

    /// <summary>What a Sprint from before #190 kept: every setup's values, without its file.</summary>
    private void CaptureWithoutFiles()
    {
        LocalSetupSnapshotStore store = new(Path.Combine(this._root, "versions"));
        LmuSetupRepository repository = new(Path.Combine(this._root, "game"));
        SetupCaptureService capture = new(store);
        foreach (GameSetupInfo info in repository.ListSetups())
        {
            store.Save(capture.Map("lemansultimate", repository.Read(info)! with { Contents = null }));
        }
    }

    [Fact]
    public void A_change_saved_in_sprint_is_written_into_the_game_folder_and_kept_as_a_version()
    {
        string path = this.Write("Spa", "Race v3", Svm(30, "-1.0 deg").ReplaceLineEndings("\r\n"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        string id = Assert.Single(library.List()).Id;
        SetupSheet before = Assert.IsType<SetupSheet>(library.Sheet(id));
        Assert.Equal("Race v3.svm", before.File);

        Assert.True(library.Save(id, before.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 28, "-1.2 deg")], out string error), error);

        // Only that line moved; every other line keeps the game's own bytes and line ending.
        string text = File.ReadAllText(path);
        Assert.Contains("CamberSetting=28//-1.2 deg\r\n", text, StringComparison.Ordinal);
        Assert.Equal(Svm(30, "-1.0 deg").ReplaceLineEndings("\r\n").Replace("CamberSetting=30//-1.0 deg", "CamberSetting=28//-1.2 deg", StringComparison.Ordinal), text);

        SetupSheet after = Assert.IsType<SetupSheet>(library.Sheet(id));
        Assert.Equal("-1.2 deg", Camber(after));
        Assert.Equal([true, false], after.Versions.Select(version => version.BySprint));
        Assert.Equal(new SetupChange("Camber", "Front left", "-1.0 deg", "-1.2 deg"), Assert.Single(after.Versions[0].Changes));
        Assert.Equal([1, null], after.Versions.Select(version => version.ChangeCount));

        // A change made on a version the file no longer holds is refused, as is a value it does not hold.
        Assert.False(library.Save(id, before.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 29, "-1.1 deg")], out error));
        Assert.Contains("since", error, StringComparison.Ordinal);
        Assert.False(library.Save(id, after.VersionId, [new GameSetupStep("FRONTLEFT", "WingSetting", 2, "P3")], out error));
        Assert.Equal("-1.2 deg", Camber(Assert.IsType<SetupSheet>(library.Sheet(id))));
    }

    [Fact]
    public void A_setting_knows_the_steps_every_setup_for_the_car_was_saved_at()
    {
        this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        this.Write("Monza", "Quali", Svm(26, "-1.4 deg"), new DateTime(2026, 10, 27, 9, 0, 0, DateTimeKind.Utc));
        // Sprint's own words for a step nobody had named are no name for it.
        this.Write("Monza", "Tried", Svm(27, "-1.4 deg + 1"), new DateTime(2026, 10, 26, 9, 0, 0, DateTimeKind.Utc));
        this.Write("Spa", "Other car", Svm(10, "-3.0 deg").Replace("Hypercar Porsche_963 WEC2024", "Hypercar Ferrari_499P WEC2024", StringComparison.Ordinal), new DateTime(2026, 10, 25, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();

        SetupSheet sheet = Assert.IsType<SetupSheet>(library.Sheet(library.List().Single(item => item.Name == "Race").Id));

        SetupKnownSteps camber = sheet.Known.Single(known => known.Key == "CamberSetting");
        Assert.Equal([new SetupStepName(26, "-1.4 deg"), new SetupStepName(30, "-1.0 deg")], camber.Steps);
    }

    [Fact]
    public void A_new_variant_is_a_copy_beside_it_named_and_tagged_after_the_variant()
    {
        string path = this.Write("Spa", "bA2_963_SPA_E_R_V3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library(withTags: true);
        string id = Assert.Single(library.List()).Id;

        string copy = Assert.IsType<string>(library.NewVariant(id, SetupConditions.Wet, SetupStyle.Safe, out string error), exactMatch: true);

        Assert.Equal("", error);
        Assert.Equal(File.ReadAllBytes(path), File.ReadAllBytes(Path.Combine(this._root, "game", "Spa", "bA2_963_SPA_E_R_V3 Wet Safe.svm")));
        SetupListItem made = library.List().Single(item => item.Id == copy);
        Assert.Equal((SetupCategory.Race, SetupConditions.Wet, SetupStyle.Safe), (made.Category, made.Conditions, made.Style));
        Assert.True(Assert.IsType<SetupSheet>(library.Sheet(copy)).Versions.Single().BySprint);

        // The same variant again takes the next free name.
        string again = Assert.IsType<string>(library.NewVariant(id, SetupConditions.Wet, SetupStyle.Safe, out _), exactMatch: true);
        Assert.Equal("bA2_963_SPA_E_R_V3 Wet Safe 2", library.List().Single(item => item.Id == again).Name);
    }

    [Fact]
    public void A_deleted_setup_leaves_the_list_and_undo_writes_it_back_as_it_was()
    {
        string path = this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        byte[] contents = File.ReadAllBytes(path);
        SetupLibrary library = this.Library();
        string id = Assert.Single(library.List()).Id;

        string file = Assert.IsType<string>(library.ForRecycling(id, out string error), exactMatch: true);
        Assert.Equal(Path.GetFullPath(path), file, ignoreCase: true);
        File.Delete(file); // What the desktop app's recycle bin does with it.
        Assert.Empty(library.List());

        Assert.True(library.Restore(id, out error), error);
        Assert.Equal(contents, File.ReadAllBytes(path));
        Assert.Equal(id, Assert.Single(library.List()).Id);
        Assert.Equal(1, Assert.Single(library.List()).Versions);

        Assert.False(library.Restore("file-missing", out error));
        Assert.Null(library.ForRecycling("file-missing", out _));
    }

    [Fact]
    public void An_import_files_each_setup_by_its_folders_or_name_and_a_same_name_becomes_a_version()
    {
        string spa = this.Write("Spa", "bA2_963_SPA_E_R_V3", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Lemans"));
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Monza"));
        string downloads = Path.Combine(this._root, "downloads");
        Directory.CreateDirectory(downloads);
        string zip = Path.Combine(downloads, "Bealien_963.zip");
        using (ZipArchive archive = ZipFile.Open(zip, ZipArchiveMode.Create))
        {
            Entry(archive, "Bealien_963/Spa/bA2_963_SPA_E_R_V3.svm", Svm(28, "-1.2 deg"));
            Entry(archive, "Bealien_963/Le Mans/bA2_963_LM_S_Q_V1.svm", Svm(30, "-1.0 deg"));
            Entry(archive, "Bealien_963/bA2_963_MONZA_W_R_V1.svm", Svm(30, "-1.0 deg"));
            Entry(archive, "Bealien_963/readme.txt", "Thanks!");
        }

        string loose = Path.Combine(downloads, "low_df.svm");
        File.WriteAllText(loose, Svm(30, "-1.0 deg"));
        string notes = Path.Combine(downloads, "notes.txt");
        File.WriteAllText(notes, "");
        SetupLibrary library = this.Library();

        SetupImportReview review = Assert.IsType<SetupImportReview>(library.ReviewImport([zip, loose, notes], out string error));

        Assert.Equal(["Spa", "Lemans", "Monza", null], review.Files.Select(file => file.Track));
        Assert.Equal(["Spa"], review.Files[0].ReplacesAt);
        Assert.Equal((SetupCategory.Race, SetupConditions.Dry, SetupStyle.Esport), (review.Files[0].Category, review.Files[0].Conditions, review.Files[0].Style));
        Assert.Equal(("Bealien_963.zip", "Porsche 963"), (review.Files[0].Source, review.Files[0].Car));
        Assert.Equal(["notes.txt is no setup file"], review.Skipped);
        Assert.Contains(new SetupImportTrack("Lemans", "Le Mans"), review.Tracks);

        Assert.Equal(2, library.Import(review.Id, [("0", "Spa"), ("1", "Lemans")], out error));
        Assert.Contains("CamberSetting=28//-1.2 deg", File.ReadAllText(spa), StringComparison.Ordinal);
        Assert.True(File.Exists(Path.Combine(this._root, "game", "Lemans", "bA2_963_LM_S_Q_V1.svm")));
        SetupSheet replaced = Assert.IsType<SetupSheet>(library.Sheet(library.List().Single(item => item.Name == "bA2_963_SPA_E_R_V3").Id));
        Assert.Equal([true, false], replaced.Versions.Select(version => version.BySprint));

        // A review is used once.
        Assert.Null(library.Import(review.Id, [("2", "Monza")], out error));
        Assert.Contains("no longer under review", error, StringComparison.Ordinal);
    }

    [Fact]
    public void An_import_skips_what_is_no_setup_and_guesses_by_the_files_own_name_first()
    {
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Spa"));
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Monza"));
        string zip = Path.Combine(this._root, "Monza pack.zip");
        using (ZipArchive archive = ZipFile.Open(zip, ZipArchiveMode.Create))
        {
            Entry(archive, "bA2_963_SPA_E_R_V3.svm", Svm(30, "-1.0 deg"));
            Entry(archive, "__MACOSX/._bA2_963_SPA_E_R_V3.svm", "resource fork");
            Entry(archive, "._stray.svm", "resource fork");
            Entry(archive, "empty.svm", "// nothing here");
        }

        SetupImportReview review = Assert.IsType<SetupImportReview>(this.Library().ReviewImport([zip], out string error), exactMatch: true);

        Assert.Equal("", error);
        Assert.Equal("Spa", Assert.Single(review.Files).Track);
        Assert.Equal(["empty.svm is no setup"], review.Skipped);
    }

    [Fact]
    public void An_import_that_writes_only_some_says_so_and_can_be_tried_again()
    {
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Spa"));
        Directory.CreateDirectory(Path.Combine(this._root, "game", "Monza"));
        string zip = Path.Combine(this._root, "pack.zip");
        using (ZipArchive archive = ZipFile.Open(zip, ZipArchiveMode.Create))
        {
            Entry(archive, "Dry/Race.svm", Svm(30, "-1.0 deg"));
            Entry(archive, "Wet/Race.svm", Svm(28, "-1.2 deg"));
            Entry(archive, "Quali.svm", Svm(26, "-1.4 deg"));
        }

        SetupLibrary library = this.Library();
        SetupImportReview review = Assert.IsType<SetupImportReview>(library.ReviewImport([zip], out _), exactMatch: true);

        // Two files of one name at one track: the second is refused, not written over the first.
        Assert.Null(library.Import(review.Id, [("0", "spa"), ("1", "Spa"), ("2", "Nowhere")], out string error));
        Assert.StartsWith("1 of 3 setups added. Not added: Race.svm: another file of that name goes to Spa; Quali.svm: the game has no track Nowhere", error, StringComparison.Ordinal);
        Assert.Contains("CamberSetting=30//", File.ReadAllText(Path.Combine(this._root, "game", "Spa", "Race.svm")), StringComparison.Ordinal);

        // Filed under the folder as the game spells it.
        Assert.Equal("Spa", Assert.Single(library.List()).Track);

        // The review stays until every file of it is written.
        Assert.Equal(1, library.Import(review.Id, [("2", "Monza")], out error));
        Assert.Null(library.Import(review.Id, [("2", "Monza")], out error));
    }

    [Fact]
    public void An_import_over_a_setup_keeps_the_file_it_replaces()
    {
        this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        Assert.Single(this.Library(indexed: true).List());

        // As a Sprint from before #190 kept it: the values, but not the file.
        LocalSetupSnapshotStore store = new(Path.Combine(this._root, "versions"));
        SetupSnapshot kept = Assert.Single(store.LoadAll());
        kept.Original = null;
        store.Save(kept);

        string loose = Path.Combine(this._root, "Race.svm");
        File.WriteAllText(loose, Svm(28, "-1.2 deg"));
        SetupLibrary library = this.Library(indexed: true);
        SetupImportReview review = Assert.IsType<SetupImportReview>(library.ReviewImport([loose], out _), exactMatch: true);
        Assert.Equal(1, library.Import(review.Id, [("0", "Spa")], out string error));

        string id = Assert.Single(library.List()).Id;
        Assert.NotNull(library.ExportFile(id, kept.Id, out error));
    }

    [Fact]
    public void A_step_goes_at_most_one_past_the_highest_any_setup_for_the_car_was_saved_at()
    {
        this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SetupLibrary library = this.Library();
        string id = Assert.Single(library.List()).Id;
        SetupSheet sheet = Assert.IsType<SetupSheet>(library.Sheet(id));

        Assert.False(library.Save(id, sheet.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 32, "-1.0 deg + 2")], out string error));
        Assert.Contains("Camber", error, StringComparison.Ordinal);
        Assert.True(library.Save(id, sheet.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 31, "-1.0 deg + 1")], out error), error);

        // Sprint's own name for that step is no name, so the next one is still past what is known.
        SetupSheet saved = Assert.IsType<SetupSheet>(library.Sheet(id));
        Assert.False(library.Save(id, saved.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 32, "-1.0 deg + 2")], out _));

        Assert.Equal(31, SetupLibrary.HighestStep(30, [new SetupStepName(26, "a"), new SetupStepName(30, "b")]));
        Assert.Equal(40, SetupLibrary.HighestStep(40, [new SetupStepName(30, "b")]));
        Assert.Equal(6, SetupLibrary.HighestStep(5, []));
    }

    [Fact]
    public void A_change_is_refused_when_the_game_saves_between_the_look_and_the_write()
    {
        string path = this.Write("Spa", "Race", Svm(30, "-1.0 deg"), new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        SavingGameRepository repository = new(new LmuSetupRepository(Path.Combine(this._root, "game")));
        SetupLibrary library = this.Library(repository: repository);
        string id = Assert.Single(library.List()).Id;
        SetupSheet sheet = Assert.IsType<SetupSheet>(library.Sheet(id));

        // The game writes the file right before Sprint reads it to change it; the timestamp stays.
        repository.BeforeRead = () =>
        {
            File.WriteAllText(path, Svm(20, "-2.0 deg"));
            File.SetLastWriteTimeUtc(path, new DateTime(2026, 10, 28, 9, 0, 0, DateTimeKind.Utc));
        };

        Assert.False(library.Save(id, sheet.VersionId, [new GameSetupStep("FRONTLEFT", "CamberSetting", 28, "-1.2 deg")], out string error));
        Assert.Equal(SetupLibrary.SavedSince, error);
        Assert.Contains("CamberSetting=20//", File.ReadAllText(path), StringComparison.Ordinal);
    }

    private static void Entry(ZipArchive archive, string name, string content)
    {
        using StreamWriter writer = new(archive.CreateEntry(name).Open());
        writer.Write(content);
    }

    private static List<(string Section, string Key, int? Step)> ValuesOf(SetupSheet sheet) =>
        [.. sheet.Readings.Select(reading => (reading.Section, reading.Key, reading.Step))];

    private static string Camber(SetupSheet sheet) => sheet.Readings.Single(reading => reading.Label == "Camber").Display;

    /// <param name="indexed">Whether the library keeps its index in the test folder, as the app does.</param>
    /// <param name="repository">The game's setups; the test folder's by default.</param>
    private SetupLibrary Library(bool withTags = false, bool indexed = false, ISetupRepository? repository = null) =>
        new(
            new SetupGame(repository ?? new LmuSetupRepository(Path.Combine(this._root, "game"))),
            new LocalSetupSnapshotStore(Path.Combine(this._root, "versions")),
            tags: withTags ? new SetupTags(Path.Combine(this._root, "setup-tags.json")) : null,
            index: indexed ? new SetupIndex(Path.Combine(this._root, "setup-index.json")) : null);

    private string Write(string track, string name, string content, DateTime lastWriteUtc)
    {
        string directory = Path.Combine(this._root, "game", track);
        Directory.CreateDirectory(directory);
        string path = Path.Combine(directory, name + ".svm");
        File.WriteAllText(path, content);
        File.SetLastWriteTimeUtc(path, lastWriteUtc);
        return path;
    }

    /// <summary>A setup folder that counts how many setup files were read.</summary>
    private sealed class CountingRepository(ISetupRepository inner) : ISetupRepository
    {
        public int Reads { get; private set; }

        public string? WatchRoot => inner.WatchRoot;

        public string FileExtension => inner.FileExtension;

        public IReadOnlyList<GameSetupInfo> ListSetups() => inner.ListSetups();

        public GameSetupSnapshot? Read(GameSetupInfo setup)
        {
            this.Reads++;
            return inner.Read(setup);
        }

        public GameSetupReading? Describe(GameSetupValue value) => inner.Describe(value);

        public GameSetupVehicle DescribeVehicle(string vehicleDescriptor) => inner.DescribeVehicle(vehicleDescriptor);

        public string TrackName(string track) => inner.TrackName(track);

        public IReadOnlyList<string> Tracks() => inner.Tracks();

        public GameSetupSnapshot Parse(GameSetupInfo setup, byte[] contents) => inner.Parse(setup, contents);

        public byte[] Apply(byte[] contents, IReadOnlyList<GameSetupStep> steps) => inner.Apply(contents, steps);

        public GameSetupInfo Write(string? track, string name, byte[] contents) => inner.Write(track, name, contents);

        public string? FileOf(string setupId) => inner.FileOf(setupId);
    }

    /// <summary>A setup folder the game writes into right before Sprint reads a file, once armed.</summary>
    private sealed class SavingGameRepository(ISetupRepository inner) : ISetupRepository
    {
        public Action? BeforeRead { get; set; }

        public string? WatchRoot => inner.WatchRoot;

        public string FileExtension => inner.FileExtension;

        public IReadOnlyList<GameSetupInfo> ListSetups() => inner.ListSetups();

        public GameSetupSnapshot? Read(GameSetupInfo setup)
        {
            this.BeforeRead?.Invoke();
            this.BeforeRead = null;
            return inner.Read(setup);
        }

        public GameSetupReading? Describe(GameSetupValue value) => inner.Describe(value);

        public GameSetupVehicle DescribeVehicle(string vehicleDescriptor) => inner.DescribeVehicle(vehicleDescriptor);

        public string TrackName(string track) => inner.TrackName(track);

        public IReadOnlyList<string> Tracks() => inner.Tracks();

        public GameSetupSnapshot Parse(GameSetupInfo setup, byte[] contents) => inner.Parse(setup, contents);

        public byte[] Apply(byte[] contents, IReadOnlyList<GameSetupStep> steps) => inner.Apply(contents, steps);

        public GameSetupInfo Write(string? track, string name, byte[] contents) => inner.Write(track, name, contents);

        public string? FileOf(string setupId) => inner.FileOf(setupId);
    }

    /// <summary>A game that stores setups and nothing else.</summary>
    private sealed class SetupGame(ISetupRepository setups) : IGameProvider
    {
        public GameDescriptor Descriptor { get; } = new(Id: "lemansultimate", Name: "Le Mans Ultimate", Transport: "shared-memory", Available: false);

        public IResultsImporter? Results => null;

        public ISetupRepository? Setups { get; } = setups;

        public IScheduleSource? Schedule => null;

        public ITelemetrySource CreateTelemetrySource() => throw new NotSupportedException();
    }
}
