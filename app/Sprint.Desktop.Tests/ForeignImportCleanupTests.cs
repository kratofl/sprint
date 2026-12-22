using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The one-time clean-up of online results that were imported as a stranger: what leaves the
/// corpus is in the backup first, and only results imported before are read again.
/// </summary>
public sealed class ForeignImportCleanupTests : IDisposable
{
    private static readonly DateTimeOffset Stamp = new(2026, 12, 1, 18, 0, 0, TimeSpan.Zero);

    private readonly string _root = TestEnv.NewTempDataRoot();
    private readonly LocalLapHistoryStore _history;
    private readonly ResultsImportLedger _ledger;
    private readonly FakeImporter _importer = new();

    public ForeignImportCleanupTests()
    {
        this._history = new LocalLapHistoryStore(Path.Combine(this._root, "lap-history"));
        this._ledger = new ResultsImportLedger(this._root);
    }

    public void Dispose() => Directory.Delete(this._root, recursive: true);

    private string BackupFolder => Path.Combine(this._root, "backups", "foreign-imports");

    [Fact]
    public void StrangersMoveToTheBackupAndTheDriversOwnLapsComeFromTheSameResults()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this.ImportAs("Alpha Tester", "solo.xml");
        LapHistorySession recorded = new() { Id = "recorded", Origin = LapHistoryOrigin.Recorded };
        this._history.Save(recorded);

        ForeignImportCleanupResult result = this.Run();

        Assert.Equal(new ForeignImportCleanupResult(Removed: 1, Imported: 1), result);
        Assert.Equal(["alpha_tester", "alpha_tester", "recorded"], this.Players(this._history));
        Assert.Equal(["bravo_tester"], this.Players(new LocalLapHistoryStore(this.BackupFolder)));
    }

    [Fact]
    public void WhatTheDriverDeclinedStaysOut()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this._ledger.MarkDeclined([Entry("declined.xml")]);
        this._importer.Files["declined.xml"] = "Bravo Tester";

        Assert.Equal(1, this.Run().Imported);
        Assert.DoesNotContain("declined.xml", this._importer.ReadIds);
    }

    [Fact]
    public void ItRunsOnce()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this.Run();
        this._importer.ReadIds.Clear();

        Assert.Equal(ForeignImportCleanupResult.Nothing, this.Run());
        Assert.Empty(this._importer.ReadIds);
    }

    [Fact]
    public void NothingIsRemovedWhileNothingSaysWhoTheDriverIs()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this._importer.LocalDriver = null;

        Assert.Equal(ForeignImportCleanupResult.Nothing, this.Run());
        Assert.Equal(["bravo_tester"], this.Players(this._history));

        // Once a solo session names the driver, a later start still cleans up.
        this._importer.LocalDriver = "Alpha Tester";
        Assert.Equal(1, this.Run().Removed);
    }

    [Fact]
    public void AnImportWhoseResultFileIsGoneStays()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this.ImportAs("Former Name", "cleared.xml");
        this._importer.Files.Remove("cleared.xml");

        Assert.Equal(1, this.Run().Removed);
        Assert.Equal(["alpha_tester", "former_name"], this.Players(this._history));
    }

    [Fact]
    public void AResultTheDriverIsNotInIsLeftToASearchByHand()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        this._importer.WithoutDriver.Add("online.xml");

        Assert.Equal(new ForeignImportCleanupResult(Removed: 1, Imported: 0), this.Run());
        Assert.True(this._ledger.IsSettled(Entry("online.xml")));
        Assert.False(this._ledger.WasImported(Entry("online.xml")));
    }

    [Fact]
    public void NothingIsRemovedThatCouldNotBeBackedUp()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        string id = Assert.Single(this._history.LoadAll()).Id;
        // A folder where the backup file belongs makes that write fail.
        Directory.CreateDirectory(Path.Combine(this.BackupFolder, id + ".json"));

        Assert.Equal(ForeignImportCleanupResult.Nothing, this.Run());
        Assert.Equal(["bravo_tester"], this.Players(this._history));
    }

    [Fact]
    public void APassInterruptedBeforeImportingIsFinishedOnTheNextStart()
    {
        this.ImportAs("Bravo Tester", "online.xml");
        LapHistorySession foreign = Assert.Single(this._history.LoadAll());
        new LocalLapHistoryStore(this.BackupFolder).Save(foreign);
        this._history.Delete(foreign.Id);

        // The game's folder is missing on that start: not finished yet.
        this._importer.Files.Remove("online.xml");
        Assert.Equal(ForeignImportCleanupResult.Nothing, this.Run());

        this._importer.Files["online.xml"] = "Bravo Tester";
        Assert.Equal(1, this.Run().Imported);
        Assert.Equal(["alpha_tester"], this.Players(this._history));
    }

    private ForeignImportCleanupResult Run() => new ForeignImportCleanup(this._history, this._ledger, this._root).Run(this._importer);

    /// <summary>Imports a result the way the old rule did, which took <paramref name="player"/> for the driver.</summary>
    private void ImportAs(string player, string file)
    {
        this._importer.Files[file] = player;
        new LapHistoryImportService(this._history).Import(new OldRule(this._importer), [Entry(file)]);
        this._ledger.MarkImported([Entry(file)]);
    }

    private IEnumerable<string> Players(ILapHistoryStore store) => store.LoadAll().Select(session => session.Id.Split('-')[^1]).Order(StringComparer.Ordinal);

    private static ResultsArchiveEntry Entry(string id) => new(id, 1024, Stamp.AddHours(id.Length));

    private static ImportedSession Session(ResultsArchiveEntry entry, string player) => new(
        "LeMansUltimate",
        "Spa-Francorchamps",
        "Porsche 963",
        ImportedSessionKind.Race,
        entry.LastWriteUtc,
        player,
        [new ImportedLap(1, 137.5, [])]);

    /// <summary>An archive of one-lap sessions, each at its own time and with its first human named beside it.</summary>
    private sealed class FakeImporter : IResultsImporter
    {
        public Dictionary<string, string> Files { get; } = [];

        public HashSet<string> WithoutDriver { get; } = [];

        public string? LocalDriver { get; set; } = "Alpha Tester";

        public List<string> ReadIds { get; } = [];

        public string SourceDescription => "the test archive";

        public IReadOnlyList<ResultsArchiveEntry> ListEntries() => [.. this.Files.Keys.Select(Entry)];

        public ImportedSession? Read(ResultsArchiveEntry entry)
        {
            this.ReadIds.Add(entry.Id);
            return this.LocalDriver is { } driver && !this.WithoutDriver.Contains(entry.Id) ? Session(entry, driver) : null;
        }

        public ImportedSession? ReadAsStranger(ResultsArchiveEntry entry)
        {
            this.ReadIds.Add(entry.Id);
            return this.LocalDriver is { } driver && this.Files[entry.Id] != driver ? Session(entry, this.Files[entry.Id]) : null;
        }
    }

    private sealed class OldRule(FakeImporter archive) : IResultsImporter
    {
        public string SourceDescription => archive.SourceDescription;

        public IReadOnlyList<ResultsArchiveEntry> ListEntries() => archive.ListEntries();

        public ImportedSession? Read(ResultsArchiveEntry entry) => Session(entry, archive.Files[entry.Id]);
    }
}
