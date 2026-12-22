using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The startup scan (#185): a ledger that makes a normal launch parse nothing, and a scan
/// that only ever proposes — nothing reaches the corpus without the driver saying yes.
/// </summary>
public sealed class ResultsImportScanTests
{
    private static readonly DateTimeOffset Stamp = new(2026, 8, 1, 18, 55, 11, TimeSpan.Zero);

    [Fact]
    public void ALaunchWithNothingNewParsesNoFiles()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(
                Entry("race.xml"),
                Entry("quali.xml"));
            ledger.MarkImported(importer.Entries);

            ResultsImportProposal found = new ResultsImportScanner(ledger).Scan(importer);

            // The whole point of the ledger: startup cost must not grow with the archive.
            Assert.True(found.IsEmpty);
            Assert.Equal(0, importer.Reads);
        });
    }

    [Fact]
    public void OnlyUnseenEntriesAreParsedAndOfferedWithAPerKindBreakdown()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(
                Entry("old-race.xml"),
                Entry("practice-1.xml"),
                Entry("practice-2.xml"),
                Entry("quali.xml"));
            importer.Kinds["practice-1.xml"] = ImportedSessionKind.Practice;
            importer.Kinds["practice-2.xml"] = ImportedSessionKind.Practice;
            importer.Kinds["quali.xml"] = ImportedSessionKind.Qualifying;
            ledger.MarkImported([Entry("old-race.xml")]);

            ResultsImportProposal found = new ResultsImportScanner(ledger).Scan(importer);

            Assert.False(found.IsEmpty);
            Assert.Equal(3, found.Entries.Count);
            // A blind "import 14 sessions?" is what the breakdown exists to replace.
            Assert.Equal(2, found.CountByKind[HistorySessionKind.Practice]);
            Assert.Equal(1, found.CountByKind[HistorySessionKind.Qualifying]);
            Assert.Equal("Practice 2, Qualifying 1", found.Summary);
            // The already-known entry was never opened.
            Assert.Equal(3, importer.Reads);
        });
    }

    [Fact]
    public void ASessionWithoutATimedLapIsSettledNotOffered()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(Entry("joined-and-left.xml")) { LapTimeSeconds = null };
            ResultsImportScanner scanner = new ResultsImportScanner(ledger);

            // There is nothing in it to import, by hand either, so it is not opened a second time.
            Assert.True(scanner.Scan(importer).IsEmpty);
            Assert.True(scanner.Scan(importer, includeDeclined: true).IsEmpty);
            Assert.Equal(1, importer.Reads);
        });
    }

    [Fact]
    public void AnEntryNothingCanBeReadFromIsOpenedOnceThenOnlyByHand()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(Entry("race.xml")) { Readable = false };
            ResultsImportScanner scanner = new ResultsImportScanner(ledger);

            Assert.True(scanner.Scan(importer).IsEmpty);
            Assert.True(scanner.Scan(importer).IsEmpty);
            Assert.Equal(1, importer.Reads);

            importer.Readable = true;
            Assert.False(scanner.Scan(importer, includeDeclined: true).IsEmpty);
        });
    }

    [Fact]
    public void ADeclinedArchiveNeverPromptsAgain()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(Entry("race.xml"));
            ResultsImportProposal found = new ResultsImportScanner(ledger).Scan(importer);
            Assert.False(found.IsEmpty);

            ledger.MarkDeclined(found.Entries);

            Assert.True(new ResultsImportScanner(ledger).Scan(importer).IsEmpty);
        });
    }

    [Fact]
    public void TheManualEntryPointStillOffersADeclinedArchive()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(Entry("race.xml"));
            ledger.MarkDeclined(importer.Entries);
            ResultsImportScanner scanner = new ResultsImportScanner(ledger);

            // "Not now" silences the startup prompt, not the driver's ability to change
            // their mind from the planner header or settings.
            Assert.True(scanner.Scan(importer).IsEmpty);
            Assert.False(scanner.Scan(importer, includeDeclined: true).IsEmpty);
        });
    }

    [Fact]
    public void TheManualEntryPointDoesNotReofferWhatIsAlreadyImported()
    {
        WithLedger(ledger =>
        {
            FakeResultsImporter importer = new FakeResultsImporter(Entry("race.xml"));
            ledger.MarkImported(importer.Entries);

            Assert.True(new ResultsImportScanner(ledger).Scan(importer, includeDeclined: true).IsEmpty);
        });
    }

    [Fact]
    public void ADeclineIsNotAnImportSoTheManualPathCanStillTakeIt()
    {
        WithLedger(ledger =>
        {
            ResultsArchiveEntry entry = Entry("race.xml");
            ledger.MarkDeclined([entry]);

            // Declining silences the prompt; it must not mark the session as already in the
            // corpus, or a driver who changes their mind could never import it.
            Assert.True(ledger.IsSettled(entry));
            Assert.False(ledger.WasImported(entry));
        });
    }

    [Fact]
    public void AnEditedArchiveFileIsOfferedAgain()
    {
        WithLedger(ledger =>
        {
            ResultsArchiveEntry original = Entry("race.xml");
            ledger.MarkImported([original]);

            // Same path, new size and stamp: the sim rewrote it, so it is not the file the
            // ledger settled.
            ResultsArchiveEntry rewritten = original with { SizeBytes = original.SizeBytes + 40, LastWriteUtc = Stamp.AddHours(1) };

            Assert.False(ledger.IsSettled(rewritten));
        });
    }

    [Fact]
    public void TheLedgerSurvivesARestart()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            ResultsArchiveEntry entry = Entry("race.xml");
            new ResultsImportLedger(root).MarkImported([entry]);

            Assert.True(new ResultsImportLedger(root).IsSettled(entry));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AMovedResultsFolderCostsOneReparseAndImportsNothingTwice()
    {
        string root = TestEnv.NewTempDataRoot();
        CollectingLapHistoryStore corpus = new CollectingLapHistoryStore();
        try
        {
            ResultsImportLedger ledger = new ResultsImportLedger(root);
            LapHistoryImportService service = new LapHistoryImportService(corpus);
            FakeResultsImporter importer = new FakeResultsImporter(Entry("race.xml"));

            ResultsImportProposal first = new ResultsImportScanner(ledger).Scan(importer);
            service.Import(importer, first.Entries);
            ledger.MarkImported(first.Entries);
            Assert.Single(corpus.Sessions);

            // The archive moves: same sessions, different ids, so the ledger cannot know them
            // and they are parsed once more. The importer's natural key is what stops the
            // corpus gaining a duplicate.
            FakeResultsImporter moved = new FakeResultsImporter(Entry("backup/race.xml"));
            ResultsImportProposal second = new ResultsImportScanner(ledger).Scan(moved);
            Assert.False(second.IsEmpty);

            LapHistoryImportReport report = service.Import(moved, second.Entries);

            Assert.Single(corpus.Sessions);
            Assert.Equal(0, report.ImportedCount);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AnArchivedCopyOfARecordedSessionDoesNotReplaceItsChannelLapWithATimeOnlyDuplicate()
    {
        CollectingLapHistoryStore corpus = new();
        corpus.Save(RecordedRace());
        ResultsArchiveEntry entry = Entry("race.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };
        FakeResultsImporter importer = new(entry);
        LapHistoryImportReport report = new LapHistoryImportService(corpus).Import(importer);

        Assert.Equal(0, report.ImportedCount);
        Assert.Equal(1, report.AlreadyImportedCount);
        Assert.Single(corpus.Sessions);
        Assert.True(Assert.Single(corpus.Sessions).Laps[0].HasChannelTrace);
    }

    [Fact]
    public void StartupDoesNotOfferAnXmlSessionThatSprintAlreadyRecorded()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            ResultsImportLedger ledger = new(root);
            CollectingLapHistoryStore corpus = new();
            corpus.Save(RecordedRace());
            ResultsArchiveEntry entry = Entry("race.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };
            FakeResultsImporter importer = new(entry);

            ResultsImportProposal first = new ResultsImportScanner(ledger, corpus).Scan(importer);

            Assert.True(first.IsEmpty);
            Assert.True(ledger.WasImported(entry));
            Assert.Equal(1, importer.Reads);

            ResultsImportProposal afterRestart = new ResultsImportScanner(new ResultsImportLedger(root), corpus).Scan(importer);
            Assert.True(afterRestart.IsEmpty);
            Assert.Equal(1, importer.Reads);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void StartupDoesNotOfferRecordedPracticeWhenLmuLapNumbersDifferAtTheBoundary()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            ResultsImportLedger ledger = new(root);
            CollectingLapHistoryStore corpus = new();
            LapHistorySession recorded = RecordedRace();
            recorded.Kind = HistorySessionKind.Practice;
            recorded.Laps[0].LapNumber = 5;
            recorded.Laps[0].IsValid = false;
            recorded.Context.CarModel = "IDEC Sport #18";
            corpus.Save(recorded);

            ResultsArchiveEntry entry = Entry("practice.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };
            FakeResultsImporter importer = new(entry);
            importer.Kinds[entry.Id] = ImportedSessionKind.Practice;
            importer.LapNumbers[entry.Id] = 6;
            importer.TrackCourse = "Circuit de Spa-Francorchamps";
            importer.CarModel = "IDEC Sport #18:ELMS25";

            ResultsImportProposal proposal = new ResultsImportScanner(ledger, corpus).Scan(importer);

            Assert.True(proposal.IsEmpty);
            Assert.True(ledger.WasImported(entry));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void StartupDoesNotOfferASessionRecordedIntoOneThatBeganHoursEarlier()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            // Sprint ran all day: a second race with the same car and track went into the session
            // the first one opened, so the recorded session began hours before this archive.
            ResultsImportLedger ledger = new(root);
            CollectingLapHistoryStore corpus = new();
            LapHistorySession recorded = RecordedRace();
            recorded.StartedAt = Stamp.AddHours(-3);
            recorded.EndedAt = Stamp.AddHours(1);
            corpus.Save(recorded);
            ResultsArchiveEntry entry = Entry("race.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };

            ResultsImportProposal proposal = new ResultsImportScanner(ledger, corpus).Scan(new FakeResultsImporter(entry));

            Assert.True(proposal.IsEmpty);
            Assert.True(ledger.WasImported(entry));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ARecordedSessionThatEndedBeforeTheArchiveBeganDoesNotSettleIt()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            ResultsImportLedger ledger = new(root);
            CollectingLapHistoryStore corpus = new();
            LapHistorySession earlier = RecordedRace();
            earlier.StartedAt = Stamp.AddHours(-3);
            earlier.EndedAt = Stamp.AddHours(-2);
            corpus.Save(earlier);
            ResultsArchiveEntry entry = Entry("race.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };

            ResultsImportProposal proposal = new ResultsImportScanner(ledger, corpus).Scan(new FakeResultsImporter(entry));

            Assert.False(proposal.IsEmpty, "the same lap time hours earlier is another session");
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ARecordedSessionWithADifferentLapTimeDoesNotSettleTheArchive()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            ResultsImportLedger ledger = new(root);
            CollectingLapHistoryStore corpus = new();
            LapHistorySession differentSession = RecordedRace();
            differentSession.Laps[0].LapTimeSeconds = 132.0;
            corpus.Save(differentSession);
            ResultsArchiveEntry entry = Entry("race.xml") with { LastWriteUtc = Stamp.AddMinutes(20) };

            ResultsImportProposal proposal = new ResultsImportScanner(
                ledger,
                corpus).Scan(new FakeResultsImporter(entry));

            Assert.False(proposal.IsEmpty);
            Assert.False(ledger.WasImported(entry));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static LapHistorySession RecordedRace() => new()
    {
        Id = "recorded-race",
        Origin = LapHistoryOrigin.Recorded,
        Kind = HistorySessionKind.Race,
        StartedAt = Stamp.AddMinutes(1),
        EndedAt = Stamp.AddMinutes(20),
        Context = new LapHistoryContext
        {
            Game = "Le Mans Ultimate",
            TrackCourse = "Spa-Francorchamps",
            CarModel = "Porsche 963",
        },
        Laps =
        [
            new LapHistoryRecord
            {
                LapNumber = 1,
                LapTimeSeconds = 131.0,
                TraceId = LapTraceId.For("recorded-race", 1),
            },
        ],
    };

    private static ResultsArchiveEntry Entry(string id) => new(id, 2048, Stamp);

    private static void WithLedger(Action<ResultsImportLedger> body)
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            body(new ResultsImportLedger(root));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private sealed class FakeResultsImporter(params ResultsArchiveEntry[] entries) : IResultsImporter
    {
        public IReadOnlyList<ResultsArchiveEntry> Entries { get; } = entries;

        public Dictionary<string, ImportedSessionKind> Kinds { get; } = [];

        public Dictionary<string, int> LapNumbers { get; } = [];

        public double? LapTimeSeconds { get; set; } = 131.0;

        public bool Readable { get; set; } = true;

        public string TrackCourse { get; set; } = "Spa-Francorchamps";

        public string CarModel { get; set; } = "Porsche 963";

        public int Reads { get; private set; }

        public string SourceDescription => "fake archive";

        public IReadOnlyList<ResultsArchiveEntry> ListEntries() => this.Entries;

        public ImportedSession? Read(ResultsArchiveEntry entry)
        {
            this.Reads++;
            if (!this.Readable)
            {
                return null;
            }

            ImportedSessionKind kind = this.Kinds.TryGetValue(entry.Id, out ImportedSessionKind stated)
                ? stated
                : ImportedSessionKind.Race;
            int lapNumber = this.LapNumbers.GetValueOrDefault(entry.Id, 1);
            return new ImportedSession(
                Game: "Le Mans Ultimate",
                TrackCourse: this.TrackCourse,
                CarModel: this.CarModel,
                Kind: kind,
                SessionTimeUtc: Stamp,
                PlayerName: "Alpha Tester",
                Laps: [new ImportedLap(lapNumber, this.LapTimeSeconds, [])]);
        }
    }

    private sealed class CollectingLapHistoryStore : ILapHistoryStore
    {
        private readonly Dictionary<string, LapHistorySession> _sessions = [];

        public IReadOnlyCollection<LapHistorySession> Sessions => this._sessions.Values;

        public IReadOnlyList<LapHistorySession> LoadAll() => [.. this._sessions.Values];

        public void Save(LapHistorySession session) => this._sessions[session.Id] = session;

        public void Delete(string sessionId) => this._sessions.Remove(sessionId);
    }
}
