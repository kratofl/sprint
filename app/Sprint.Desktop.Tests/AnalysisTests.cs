using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.Charts;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Games;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The Analysis view's rules (#196): narrowing the corpus down to one session, then comparing two
/// of its laps. Avalonia-free, so the whole selection story is a unit test.
/// <para>
/// The cascade exists because a flat list of every lap is unusable once a driver has real
/// mileage — driver feedback, 2026-08-03.
/// </para>
/// </summary>
public sealed class AnalysisTests
{
    private static readonly DateTimeOffset Evening = new(2026, 8, 2, 19, 0, 0, TimeSpan.Zero);
    private const double TrackLength = 5000;
    private const string Lmu = "Le Mans Ultimate";

    /// <summary>Every distinct track name in a real Le Mans Ultimate history, 2026-08-05.</summary>
    private static readonly string[] LmuCorpusTracks =
    [
        "Algarve International Circuit",
        "Autodromo Enzo e Dino Ferrari",
        "Autódromo José Carlos Pace",
        "Autodromo Nazionale Monza",
        "Bahrain International Circuit",
        "Circuit de Barcelona",
        "Circuit de la Sarthe",
        "Circuit de la Sarthe Mulsanne",
        "Circuit de Spa-Francorchamps",
        "Circuit de Spa-Francorchamps Endurance",
        "Circuit of the Americas",
        "Daytona International Speedway Road Course",
        "Fuji Speedway Classic",
        "Monza Curva Grande Circuit",
        "Paul Ricard - ELMS",
        "Sebring International Raceway",
        "Silverstone Grand Prix Circuit - ELMS",
    ];

    [Fact]
    public void CarArtworkUsesStableModelIdentityAndReportsMissingAssetsHonestly()
    {
        AnalysisCarArtwork mclaren = AnalysisArtworkCatalog.ResolveCar("Le Mans Ultimate", "McLaren 720S LMGT3 Evo");
        AnalysisCarArtwork porsche = AnalysisArtworkCatalog.ResolveCar("Le Mans Ultimate", "Porsche 911 GT3 R LMGT3");
        AnalysisCarArtwork porschePrototype = AnalysisArtworkCatalog.ResolveCar("Le Mans Ultimate", "Porsche 963");

        Assert.Equal("mclaren-720s-lmgt3-evo", mclaren.Identity);
        Assert.Equal("porsche-911-gt3-r-lmgt3", porsche.Identity);
        Assert.NotEqual(mclaren.Identity, porsche.Identity);
        Assert.True(mclaren.IsMissing);
        Assert.True(porsche.IsMissing);
        Assert.Null(mclaren.AssetFileName);
        Assert.Null(porsche.AssetFileName);
        Assert.Equal("car-porsche-963.jpg", porschePrototype.AssetFileName);
    }

    [Fact]
    public void CarClassDisplayUsesCompactBadgesAndCanonicalFullNames()
    {
        IReadOnlyList<GameCarClass> options = GameCarClassCatalog.Classes(
            "Le Mans Ultimate",
            ["Hypercar", "LMP2", "LMGT3", "GTE", "LMP3"]);

        Assert.Equal(
            ("HYP", "Hypercar"),
            (LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "Hypercar")).Abbreviation,
             LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "Hypercar")).Name));
        Assert.Equal(
            ("LMP2", "LMP2"),
            (LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMP2")).Abbreviation,
             LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMP2")).Name));
        Assert.Equal(
            ("LMGT3", "LMGT3"),
            (LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMGT3")).Abbreviation,
             LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMGT3")).Name));
        Assert.Equal(
            ("GTE", "GTE"),
            (LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "GTE")).Abbreviation,
             LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "GTE")).Name));
        Assert.Equal(
            ("LMP3", "LMP3"),
            (LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMP3")).Abbreviation,
             LapCorpusFilter.DisplayClass(options.Single(option => option.Id == "LMP3")).Name));

        GameCarClass unknown = GameCarClassCatalog.Classes("Another Game", ["GT3_WORLD-CHALLENGE"]).Single();
        AnalysisCarClassDisplay unknownDisplay = LapCorpusFilter.DisplayClass(unknown);
        Assert.Equal("GT3-WC", unknownDisplay.Abbreviation);
        Assert.Equal("GT3 WORLD CHALLENGE", unknownDisplay.Name);
    }

    [Fact]
    public void TrackArtworkResolvesDistinctRealLayoutsAndSpaAliases()
    {
        AnalysisTrackArtwork? barcelona = AnalysisArtworkCatalog.ResolveTrack(Lmu, "Circuit de Barcelona-Catalunya");
        AnalysisTrackArtwork? leMans = AnalysisArtworkCatalog.ResolveTrack(Lmu, "Circuit de la Sarthe");
        AnalysisTrackArtwork? spa = AnalysisArtworkCatalog.ResolveTrack(Lmu, "Spa-Francorchamps");
        AnalysisTrackArtwork? spaEndurance = AnalysisArtworkCatalog.ResolveTrack(Lmu, "Spa-Francorchamps Endurance");
        Assert.NotNull(barcelona);
        Assert.NotNull(leMans);
        Assert.NotNull(spa);
        Assert.NotNull(spaEndurance);

        Assert.Equal("track-barcelona.svg", barcelona.AssetFileName);
        Assert.Equal("track-le-mans.svg", leMans.AssetFileName);
        Assert.NotEqual(barcelona.AssetFileName, leMans.AssetFileName);
        // Two layouts of one place share its outline; two places never share one.
        Assert.Equal(spa.AssetFileName, spaEndurance.AssetFileName);
        Assert.Equal(spa.Identity, spaEndurance.Identity);
        Assert.Null(AnalysisArtworkCatalog.ResolveTrack(Lmu, "Nürburgring Nordschleife"));
    }

    [Fact]
    public void EveryTrackTheGameRecordsHasItsOwnCircuitLayout()
    {
        // The exact TrackCourse names Le Mans Ultimate wrote into a real driver's history.
        IReadOnlyList<GameCircuit> circuits = GameTrackCatalog.Circuits(Lmu, LmuCorpusTracks);

        Dictionary<string, string?> artwork = circuits.ToDictionary(
            circuit => circuit.Name,
            circuit => AnalysisArtworkCatalog.ResolveCircuit(circuit.Id)?.AssetFileName);
        Assert.DoesNotContain(null, artwork.Values);
        Assert.Equal(artwork.Count, artwork.Values.Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void LayoutVariantsShareOneCircuitCardAndAreAskedAfterwards()
    {
        IReadOnlyList<GameCircuit> circuits = GameTrackCatalog.Circuits(Lmu, LmuCorpusTracks);

        // 17 recorded track names, 14 places: variants are not places of their own.
        Assert.Equal(17, LmuCorpusTracks.Length);
        Assert.Equal(14, circuits.Count);
        GameCircuit spa = circuits.Single(circuit => circuit.Id == "spa");
        Assert.Equal("Circuit de Spa-Francorchamps", spa.Name);
        Assert.True(spa.LayoutIsAChoice);
        Assert.Equal(["Grand Prix", "Endurance"], spa.Layouts.Select(layout => layout.Label));
        Assert.False(circuits.Single(circuit => circuit.Id == "sebring").LayoutIsAChoice);

        // An unknown track keeps the name the game gave it rather than joining a circuit it may
        // not belong to.
        GameCircuit unknown = GameTrackCatalog.Circuits(Lmu, ["Nürburgring Nordschleife"]).Single();
        Assert.Equal("Nürburgring Nordschleife", unknown.Name);
        Assert.False(unknown.LayoutIsAChoice);
    }

    [Fact]
    public void ASessionSaysItsCircuitLayoutAndCountryAndAnUnknownTrackGuessesNone()
    {
        CorpusSession endurance = new CorpusSession(
            "hs-1",
            new LapHistoryContext { Game = "LeMansUltimate", TrackCourse = "Circuit de Spa-Francorchamps Endurance", CarModel = "LMP2 ELMS", CarClass = "LMP2_ELMS", CarType = "Oreca 07" },
            HistorySessionKind.Race,
            LapHistoryOrigin.Recorded,
            Evening,
            LapCount: 20,
            TracedLapCount: 20,
            BestLapSeconds: 130.2,
            SharedFrom: null);
        Assert.Equal(("spa", "Circuit de Spa-Francorchamps", "Endurance", "BE"), (endurance.CircuitId, endurance.CircuitName, endurance.Layout, endurance.Country));
        Assert.Equal(("LMP2 ELMS", "Oreca"), (endurance.ClassTag, endurance.Make));

        CorpusSession unknown = endurance with { Context = new LapHistoryContext { Game = "LeMansUltimate", TrackCourse = "Nürburgring Nordschleife" } };
        Assert.Equal(("Nürburgring Nordschleife", "Nürburgring Nordschleife", null), (unknown.CircuitName, unknown.Layout, unknown.Country));
    }

    [Theory]
    [InlineData("Daytonarc", "daytona", "Road Course")]
    [InlineData("Long Beach", "long-beach", "Street Circuit")]
    [InlineData("Watkins Glen International", "watkins-glen", "Grand Prix")]
    [InlineData("Watkinsglen Short", "watkins-glen", "Short")]
    [InlineData("Indianapolis Road Course", "indianapolis", "Road Course")]
    public void TheSetupFoldersOfTheAmericanCircuitsAreKnown(string folder, string circuitId, string layout)
    {
        Assert.Equal(circuitId, GameTrackCatalog.CircuitId(Lmu, folder));
        Assert.Equal(layout, GameTrackCatalog.LayoutLabel(Lmu, folder));
        Assert.Equal("US", GameTrackCatalog.Country(Lmu, folder));
    }

    [Theory]
    [InlineData("Silverstone Grand Prix Circuit", "Grand Prix")]
    [InlineData("Silverstone Grand Prix Circuit - ELMS", "Grand Prix · ELMS")]
    [InlineData("Silverstone Grand Prix Circuit - WEC", "Grand Prix · WEC")]
    public void EverySeriesNameOfSilverstoneIsTheOneCircuit(string track, string layout)
    {
        Assert.Equal("silverstone", GameTrackCatalog.CircuitId(Lmu, track));
        Assert.Equal(layout, GameTrackCatalog.LayoutLabel(Lmu, track));
        Assert.Equal("GB", GameTrackCatalog.Country(Lmu, track));
    }

    [Fact]
    public void PickingACircuitWithSeveralLayoutsLeavesTheLayoutUnanswered()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-spa", "Circuit de Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-spa-e", "Circuit de Spa-Francorchamps Endurance", "Hypercar", "Porsche 963", Evening.AddHours(-1)),
            Session("hs-monza", "Autodromo Nazionale Monza", "Hypercar", "Porsche 963", Evening.AddHours(-2)));

        Assert.Equal(["spa", "monza"], filter.Circuits.Select(circuit => circuit.Id));

        filter.SelectCircuit("spa");
        Assert.True(filter.LayoutIsAChoice);
        Assert.Null(filter.Track);
        Assert.Equal(1, filter.SessionsOnLayout("Circuit de Spa-Francorchamps Endurance"));

        filter.SelectTrack("Circuit de Spa-Francorchamps Endurance");
        Assert.Equal("spa", filter.Circuit);
        Assert.Single(filter.Sessions);

        // One layout is not a question, so choosing the place answers it.
        filter.SelectCircuit("monza");
        Assert.False(filter.LayoutIsAChoice);
        Assert.Equal("Autodromo Nazionale Monza", filter.Track);
    }

    // ── The narrowing cascade ────────────────────────────────────────────────

    [Fact]
    public void GamesAndTracksAreOfferedMostRecentlyDrivenFirst()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-spa", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-7)),
            Session("hs-monza", "Monza", "Hypercar", "Porsche 963", Evening));

        Assert.Equal(["Le Mans Ultimate"], filter.Games);
        Assert.Equal("Le Mans Ultimate", filter.Game);
        Assert.Equal(["Monza", "Spa-Francorchamps"], filter.Tracks);
        // A real choice stays unanswered until the track step.
        Assert.Null(filter.Track);
    }

    [Fact]
    public void PickingAGameKeepsTracksFromOtherGamesOutOfTheNextStep()
    {
        LapHistorySession lmu = HistorySession("hs-lmu", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        LapHistorySession acc = HistorySession("hs-acc", "Monza", "GT3", "Ferrari 296", Evening.AddHours(-1), traced: true, game: "Assetto Corsa Competizione");
        LapCorpusFilter filter = Filter(lmu, acc);

        Assert.Null(filter.Game);
        filter.SelectGame("Assetto Corsa Competizione");

        Assert.Equal(["Monza"], filter.Tracks);
        Assert.Equal("Monza", filter.Track);
        Assert.Equal("GT3", filter.CarClass);
    }

    [Fact]
    public void ASingleClassAndCarArePreselectedRatherThanAsked()
    {
        // "falls dann nur ein gibt dann direkt das vor auswählen" — a step with one answer is
        // not a question.
        LapCorpusFilter filter = Filter(Session("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));

        Assert.Equal("Hypercar", filter.CarClass);
        Assert.Equal("Porsche 963", filter.CarModel);
        Assert.False(filter.ClassIsAChoice);
        Assert.False(filter.CarModelIsAChoice);
    }

    [Fact]
    public void TwoClassesAtOneTrackAreAChoiceAndNarrowTheCarsUnderThem()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-hyper", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-gt3", "Spa-Francorchamps", "GT3", "Ferrari 296", Evening.AddHours(-2)),
            Session("hs-gt3b", "Spa-Francorchamps", "GT3", "BMW M4", Evening.AddHours(-3)));

        Assert.True(filter.ClassIsAChoice);
        Assert.Equal(["Hypercar", "LMGT3"], filter.Classes);

        filter.SelectClass("GT3");

        Assert.Equal(["BMW M4", "Ferrari 296"], filter.CarModels);
        // Two cars in the class, so the driver still has to say which.
        Assert.True(filter.CarModelIsAChoice);
        Assert.Null(filter.CarModel);
    }

    [Fact]
    public void PickingAClassWithOneCarStillPreselectsThatCar()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-hyper", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-gt3", "Spa-Francorchamps", "GT3", "Ferrari 296", Evening.AddHours(-2)));

        filter.SelectClass("GT3");

        Assert.Equal("Ferrari 296", filter.CarModel);
    }

    [Fact]
    public void ASessionWithNoCarClassIsNamedRatherThanHidden()
    {
        LapCorpusFilter filter = Filter(Session("hs-1", "Spa-Francorchamps", carClass: null, "Porsche 963", Evening));

        Assert.Equal([LapCorpusFilter.UnspecifiedClass], filter.Classes);
        Assert.Equal(LapCorpusFilter.UnspecifiedClass, filter.CarClass);
        Assert.Single(filter.Sessions);
    }

    [Fact]
    public void ChangingTrackForgetsEverythingUnderTheOldOne()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-spa", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-monza-a", "Monza", "GT3", "Ferrari 296", Evening.AddDays(-1)),
            Session("hs-monza-b", "Monza", "GT3", "BMW M4", Evening.AddDays(-2)));

        filter.SelectTrack("Monza");

        Assert.Equal("LMGT3", filter.CarClass);
        // Two cars at Monza, so nothing is assumed.
        Assert.Null(filter.CarModel);
        Assert.All(filter.Sessions, session => Assert.Equal("Monza", session.Context.TrackCourse));
    }

    [Fact]
    public void LmuClassAliasesCombineUnderReadableGameClassNames()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-hyper", "Spa-Francorchamps", "Hyper", "Porsche 963", Evening),
            Session("hs-hypercar", "Spa-Francorchamps", "Hypercar", "Ferrari 499P", Evening.AddHours(-1)),
            Session("hs-lmp2", "Monza", "LMP2_ELMS", "Oreca 07", Evening.AddHours(-2)));

        filter.SelectTrack("Spa-Francorchamps");

        Assert.Equal(["Hypercar"], filter.Classes);
        Assert.Equal(["Ferrari 499P", "Porsche 963"], filter.CarModels);
        Assert.Equal(["Hypercar", "LMP2", "LMGT3", "GTE"], filter.ClassOptions.Select(option => option.Name));
    }

    [Fact]
    public void UnknownGameClassNamesRemainReadableWithoutSharingLmuAliases()
    {
        IReadOnlyList<GameCarClass> classes = GameCarClassCatalog.Classes("Another Game", ["GT3_WORLD-CHALLENGE"]);

        GameCarClass definition = Assert.Single(classes);
        Assert.Equal("GT3 WORLD CHALLENGE", definition.Name);
        Assert.Equal("GT3_WORLD-CHALLENGE", GameCarClassCatalog.CanonicalId("Another Game", definition.Id));
    }

    [Fact]
    public void TheDayFilterIsOptionalAndNarrowsToOneEvening()
    {
        // "gestern um 19:00 war eine session die will ich anschauen".
        LapCorpusFilter filter = Filter(
            Session("hs-today", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-yesterday", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-1)));

        Assert.Null(filter.Day);
        Assert.Equal(2, filter.Sessions.Count);

        DateOnly yesterday = filter.Days.Last();
        filter.SelectDay(yesterday);

        Assert.Equal("hs-yesterday", Assert.Single(filter.Sessions).Id);
    }

    [Fact]
    public void TheDateRangeIsInclusiveAndCanBeOpenEnded()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-today", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-yesterday", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-1)),
            Session("hs-older", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-2)));

        DateOnly yesterday = DateOnly.FromDateTime(Evening.AddDays(-1).LocalDateTime);
        filter.SelectDateRange(yesterday, null);
        Assert.Equal(["hs-today", "hs-yesterday"], filter.Sessions.Select(session => session.Id));

        filter.SelectDateRange(null, yesterday);
        Assert.Equal(["hs-yesterday", "hs-older"], filter.Sessions.Select(session => session.Id));

        filter.SelectDateRange(yesterday, yesterday);
        Assert.Equal("hs-yesterday", Assert.Single(filter.Sessions).Id);

        Assert.Throws<ArgumentException>(() => filter.SelectDateRange(yesterday, yesterday.AddDays(-1)));

        filter.SelectDateFrom(yesterday.AddDays(1));
        Assert.Equal(filter.DateFrom, filter.DateTo);
        filter.SelectDateTo(yesterday.AddDays(-2));
        Assert.Equal(filter.DateFrom, filter.DateTo);
    }

    [Fact]
    public void DaysReadTheWayADriverNamesThem()
    {
        DateOnly today = new DateOnly(2026, 8, 3);

        Assert.Equal("Today", LapCorpusFilter.DayLabel(today, today));
        Assert.Equal("Yesterday", LapCorpusFilter.DayLabel(today.AddDays(-1), today));
        Assert.Equal("Fri 31 Jul", LapCorpusFilter.DayLabel(new DateOnly(2026, 7, 31), today));
    }

    [Fact]
    public void SessionsAreListedNewestFirstWithTheirTimeAndBestLap()
    {
        LapCorpusFilter filter = Filter(
            Session("hs-early", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddHours(-3)),
            Session("hs-late", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));

        IReadOnlyList<CorpusSession> sessions = filter.Sessions;

        Assert.Equal("hs-late", sessions[0].Id);
        Assert.Contains("Practice", sessions[0].Label, StringComparison.Ordinal);
        Assert.Contains("3 laps", sessions[0].Detail, StringComparison.Ordinal);
        Assert.Contains("best 1:41.0", sessions[0].Detail, StringComparison.Ordinal);
    }

    [Fact]
    public void ASharedSessionIsLabelledByWhoDroveIt()
    {
        LapHistorySession session = HistorySession("hs-shared", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        session.Origin = LapHistoryOrigin.Shared;
        session.SharedFrom = "Ada";

        Assert.Equal("Shared by Ada", Filter(session).Sessions[0].Label);
    }

    [Fact]
    public void ASessionWithNoTracedLapsSaysSoBeforeItIsOpened()
    {
        LapCorpusFilter filter = Filter(HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: false));

        Assert.False(filter.Sessions[0].HasChannels);
    }

    // ── Laps within a session ────────────────────────────────────────────────

    [Fact]
    public void AnalysisPrefersARecordedChannelSessionOverItsImportedTimeOnlyCopy()
    {
        LapHistorySession recorded = HistorySession(
            "recorded",
            "Spa-Francorchamps",
            "LMP2",
            "IDEC Sport #18",
            Evening,
            traced: true);
        LapHistorySession imported = HistorySession(
            "imported",
            "Circuit de Spa-Francorchamps",
            "LMP2",
            "IDEC Sport #18:ELMS25",
            Evening.AddMinutes(10),
            traced: false);
        imported.Origin = LapHistoryOrigin.Imported;

        CorpusSession visible = Assert.Single(BrowserFor(recorded, imported).Sessions());

        Assert.Equal(recorded.Id, visible.Id);
        Assert.True(visible.HasChannels);
    }

    [Fact]
    public void AnalysisRecoversRecordedChannelsMislabelledInvalidByTheLmuCrossingFrame()
    {
        LapHistorySession recorded = HistorySession(
            "recorded",
            "Spa-Francorchamps",
            "Hypercar",
            "Porsche 963",
            Evening,
            traced: true);
        foreach (LapHistoryRecord lap in recorded.Laps)
        {
            lap.IsValid = false;
        }

        LapHistorySession imported = HistorySession(
            "imported",
            "Spa-Francorchamps",
            "Hypercar",
            "Porsche 963",
            Evening.AddMinutes(10),
            traced: false);
        imported.Origin = LapHistoryOrigin.Imported;

        LapCorpusBrowser browser = BrowserFor(recorded, imported);
        CorpusSession visible = Assert.Single(browser.Sessions());
        IReadOnlyList<CorpusLap> laps = browser.Laps(visible);

        Assert.Equal(recorded.Id, visible.Id);
        Assert.All(laps, lap => Assert.True(lap.HasChannels));
        Assert.Equal(3, laps.Count);
    }

    [Fact]
    public void AnalysisKeepsASeparateImportedSessionWithDifferentLapTimes()
    {
        LapHistorySession recorded = HistorySession(
            "recorded",
            "Spa-Francorchamps",
            "Hypercar",
            "Porsche 963",
            Evening,
            traced: true);
        LapHistorySession imported = HistorySession(
            "imported",
            "Spa-Francorchamps",
            "Hypercar",
            "Porsche 963",
            Evening.AddMinutes(10),
            traced: false);
        imported.Origin = LapHistoryOrigin.Imported;
        foreach (LapHistoryRecord lap in imported.Laps)
        {
            lap.LapTimeSeconds += 0.5;
        }

        Assert.Equal(2, BrowserFor(recorded, imported).Sessions().Count);
    }

    [Fact]
    public void AnEmptyCorpusSaysSoRatherThanShowingAnEmptyChart()
    {
        AnalysisController controller = new AnalysisController(new LapCorpusBrowser(new FakeHistory(), new FakeTraces()));

        AnalysisState state = controller.Load();

        Assert.True(state.Filter.IsEmpty);
        Assert.Null(state.Stack);
        Assert.Contains("No laps recorded yet", state.Notice, StringComparison.Ordinal);
    }

    [Fact]
    public void OpeningThePageWaitsForAnExplicitSessionChoice()
    {
        LapCorpusBrowser browser = BrowserFor(
            Session("hs-old", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-1)),
            Session("hs-new", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        AnalysisController controller = new AnalysisController(browser);

        Assert.Null(controller.Load().Session);
        Assert.Equal("hs-new", controller.CreateSessionFilter().Sessions[0].Id);
    }

    [Fact]
    public void LapsAreListedFastestFirstWithTheirTier()
    {
        AnalysisController controller = Controller(out LapCorpusBrowser? browser, Session("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        AnalysisState state = controller.Load();

        IReadOnlyList<CorpusLap> laps = browser.Laps(state.Session);

        Assert.Equal([101.0, 102.0, 103.0], laps.Select(lap => lap.LapTimeSeconds));
        Assert.All(laps, lap => Assert.Equal(LapTargetTier.FullTrace, lap.Tier));
        Assert.Equal("Lap 1 · 1:41.0", laps[0].Label);
    }

    [Fact]
    public void LapSidebarCanFilterByChannelsAndSortByLapNumber()
    {
        LapHistorySession session = HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        session.Laps[1].TraceId = null;
        LapCorpusBrowser browser = BrowserFor(session);
        IReadOnlyList<CorpusLap> described = browser.Laps(browser.Sessions()[0]);

        IReadOnlyList<CorpusLap> channels = AnalysisLapList.Apply(described, AnalysisLapFilter.WithChannels, AnalysisLapSort.LapNumber);
        IReadOnlyList<CorpusLap> timeOnly = AnalysisLapList.Apply(described, AnalysisLapFilter.TimeOnly, AnalysisLapSort.Fastest);

        Assert.Equal([1, 3], channels.Select(lap => lap.LapNumber));
        Assert.Equal(2, Assert.Single(timeOnly).LapNumber);
    }

    [Fact]
    public void ALapCarriesItsSectorsAndASessionHowWetItWas()
    {
        // The Sessions page's pace chart shows a lap's sectors on hover and the weekend's weather.
        LapHistorySession session = HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        session.Laps[0].SectorsSeconds = [40.1, 35.2, 25.7];
        session.Conditions.PathWetness = 0.4;
        LapCorpusBrowser browser = BrowserFor(session);

        CorpusSession listed = Assert.Single(browser.Sessions());
        IReadOnlyList<CorpusLap> laps = browser.Laps(listed);

        Assert.Equal(0.4, listed.Wetness);
        Assert.Equal([40.1, 35.2, 25.7], laps.Single(lap => lap.LapNumber == 1).Sectors);
        Assert.Empty(laps.Single(lap => lap.LapNumber == 2).Sectors);
    }

    [Fact]
    public void ASessionBelongsToThePlanOfItsNewestLapThatHadOne()
    {
        // Sessions groups a plan's weekend by this id; a session no plan ran during has none.
        LapHistorySession planned = HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        planned.Laps[0].PlanId = "plan-old";
        planned.Laps[1].PlanId = "plan-new";
        LapHistorySession unplanned = HistorySession("hs-2", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddHours(1), traced: true);

        IReadOnlyList<CorpusSession> listed = BrowserFor(planned, unplanned).Sessions();

        Assert.Equal("plan-new", listed.Single(session => session.Id == "hs-1").PlanId);
        Assert.Null(listed.Single(session => session.Id == "hs-2").PlanId);
    }

    [Fact]
    public void ASessionSaysItsTimeOnTrackAndItsCleanLaps()
    {
        // The Overview's figures: every timed lap is time on track, an invalid one too; a lap
        // counts as clean by the run-pace rule (no out-lap, no in-lap, within 7 % of the run's best).
        LapHistorySession session = HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        foreach (LapHistoryRecord lap in session.Laps)
        {
            lap.Outing = 1;
            lap.PitLane = false;
        }

        session.Laps[0].PitLane = true;
        session.Laps.Add(new LapHistoryRecord { LapNumber = 4, Outing = 1, PitLane = false, IsValid = true, LapTimeSeconds = 130 });
        session.Laps.Add(new LapHistoryRecord { LapNumber = 5, Outing = 1, PitLane = false, IsValid = false, LapTimeSeconds = 99 });

        CorpusSession listed = Assert.Single(BrowserFor(session).Sessions());

        Assert.Equal(101 + 102 + 103 + 130 + 99, listed.DrivenSeconds, 6);
        Assert.Equal(4, listed.LapCount);
        Assert.Equal(2, listed.CleanLaps);
    }

    [Fact]
    public void AnInvalidLapIsNotOfferedAsSomethingToShapeACornerAgainst()
    {
        LapHistorySession session = HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: true);
        session.Laps[0].IsValid = false;
        AnalysisController controller = Controller(out LapCorpusBrowser? browser, session);

        Assert.DoesNotContain(browser.Laps(controller.Load().Session), lap => lap.LapNumber == 1);
    }

    [Fact]
    public void ALapWithoutChannelsIsStillListedWithTheReasonItCannotBeOverlaid()
    {
        // Hiding it would read as "that lap is gone", which is false — the lap is there, its
        // channels are not.
        AnalysisController controller = Controller(
            out LapCorpusBrowser? browser,
            HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: false));

        CorpusLap lap = browser.Laps(controller.Load().Session)[0];

        Assert.Equal(LapTargetTier.ReferenceCurve, lap.Tier);
        Assert.False(lap.HasChannels);
        Assert.Contains("No channels", lap.UnavailableReason!, StringComparison.Ordinal);
    }

    [Fact]
    public void TwoLapsOverlayOnOneSharedDomain()
    {
        AnalysisController controller = Controller(out LapCorpusBrowser? browser, Session("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        IReadOnlyList<CorpusLap> laps = browser.Laps(controller.Load().Session);

        controller.SelectPrimary(laps[0]);
        controller.SelectComparison(laps[1]);
        AnalysisState state = controller.State();

        ChartPanel speed = state.Stack!.Charts.Single(chart => chart.Title == "Speed");
        Assert.Equal(ChartDomainKind.TrackPosition, state.Stack.Domain.Kind);
        Assert.Contains(speed.Series, series => series.Role == ChartSeriesRole.Current);
        Assert.Contains(speed.Series, series => series.Role == ChartSeriesRole.Comparison);
    }

    [Fact]
    public void LapChoicesSurviveSwitchingSessionSoTwoRunsCanBeCompared()
    {
        // Tonight's lap against the best ever is the comparison that matters most, and it needs
        // no extra UI — only changing track invalidates a pick.
        AnalysisController controller = Controller(
            out LapCorpusBrowser? browser,
            Session("hs-old", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening.AddDays(-1)),
            Session("hs-new", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        AnalysisState state = controller.Load();

        controller.SelectPrimary(browser.Laps(state.Session)[0]);
        CorpusSession old = controller.Filter.Sessions.Single(session => session.Id == "hs-old");
        controller.SelectSession(old);
        controller.SelectComparison(browser.Laps(old)[0]);

        AnalysisState overlaid = controller.State();
        Assert.Equal("hs-new", overlaid.Primary!.SessionId);
        Assert.Equal("hs-old", overlaid.Comparison!.SessionId);
        Assert.NotNull(overlaid.Stack);
    }

    [Fact]
    public void ChangingTrackDropsTheLapChoicesTheyBelongedToTheOldOne()
    {
        AnalysisController controller = Controller(
            out LapCorpusBrowser? browser,
            Session("hs-spa", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening),
            Session("hs-monza", "Monza", "Hypercar", "Porsche 963", Evening.AddDays(-1)));
        AnalysisState state = controller.Load();
        controller.SelectPrimary(browser.Laps(state.Session)[0]);

        controller.SelectTrack("Monza");

        Assert.Null(controller.State().Primary);
    }

    [Fact]
    public void PickingTheComparisonAgainClearsIt()
    {
        AnalysisController controller = Controller(out LapCorpusBrowser? browser, Session("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        IReadOnlyList<CorpusLap> laps = browser.Laps(controller.Load().Session);

        controller.SelectComparison(laps[1]);
        controller.SelectComparison(laps[1]);

        Assert.Null(controller.State().Comparison);
    }

    [Fact]
    public void SelectingALapWithNoChannelsExplainsWhyNothingIsDrawn()
    {
        AnalysisController controller = Controller(
            out LapCorpusBrowser? browser,
            HistorySession("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening, traced: false));

        controller.SelectPrimary(browser.Laps(controller.Load().Session)[0]);
        AnalysisState state = controller.State();

        Assert.Null(state.Stack);
        Assert.Contains("No channels", state.Notice!, StringComparison.Ordinal);
    }

    [Fact]
    public void AFilterThatMatchesNothingSaysSo()
    {
        AnalysisController controller = Controller(out _, Session("hs-1", "Spa-Francorchamps", "Hypercar", "Porsche 963", Evening));
        controller.Load();

        controller.SelectDay(new DateOnly(2020, 1, 1));

        Assert.Contains("No sessions match", controller.State().Notice!, StringComparison.Ordinal);
    }

    [Fact]
    public void SharedChannelsAreTheIntersectionOfWhatBothLapsCarry()
    {
        Assert.DoesNotContain(LapTraceChannels.Gear, LapCorpusBrowser.SharedChannels(Trace(), TraceWithoutGear()));
        Assert.Contains(LapTraceChannels.SpeedKph, LapCorpusBrowser.SharedChannels(Trace(), TraceWithoutGear()));
    }

    [Fact]
    public void The_list_gets_every_session_with_its_runs_and_an_open_session_gets_every_lap_on_its_course()
    {
        LapHistorySession spa = Session("spa", "Spa", "Hypercar", "Porsche 963", Evening);
        spa.Laps[0].Outing = 1;
        spa.Laps[1].Outing = 1;
        spa.Laps[2].Outing = 2;
        LapHistorySession olderSpa = Session("spa-older", "Spa", "Hypercar", "Porsche 963", Evening.AddDays(-1));
        LapHistorySession monza = Session("monza", "Monza", "Hypercar", "Porsche 963", Evening.AddDays(-2));
        AnalysisController controller = Controller(out _, spa, olderSpa, monza);

        AnalysisState state = controller.State();

        Assert.Equal(["spa", "spa-older", "monza"], state.Sessions.Select(session => session.Id));
        Assert.Equal([2, 0, 0], state.Sessions.Select(session => session.Runs));
        Assert.Equal("spa", state.Session?.Id);
        Assert.Equal(6, state.CourseLaps.Count);
        Assert.All(state.CourseLaps, lap => Assert.Equal("Spa", lap.Context.TrackCourse));
        Assert.Equal("monza", controller.FindSession("monza")?.Id);
        Assert.Null(controller.FindSession("gone"));
    }

    // ── Fixtures ─────────────────────────────────────────────────────────────

    private static AnalysisController Controller(
        out LapCorpusBrowser browser,
        params LapHistorySession[] sessions)
    {
        browser = BrowserFor(sessions);
        AnalysisController controller = new AnalysisController(browser);
        controller.Load();
        controller.SelectSession(browser.Sessions().FirstOrDefault());
        return controller;
    }

    private static LapCorpusFilter Filter(params LapHistorySession[] sessions) =>
        new(BrowserFor(sessions).Sessions());

    private static LapCorpusBrowser BrowserFor(params LapHistorySession[] sessions)
    {
        FakeTraces traces = new FakeTraces();
        FakeHistory history = new FakeHistory();
        foreach (LapHistorySession session in sessions)
        {
            history.Add(session, traces, Trace());
        }

        return new LapCorpusBrowser(history, traces);
    }

    private static LapHistorySession Session(
        string id,
        string track,
        string? carClass,
        string car,
        DateTimeOffset at) => HistorySession(id, track, carClass, car, at, traced: true);

    private static LapHistorySession HistorySession(
        string id,
        string track,
        string? carClass,
        string car,
        DateTimeOffset at,
        bool traced,
        string game = "Le Mans Ultimate")
    {
        LapHistorySession session = new LapHistorySession
        {
            Id = id,
            Kind = HistorySessionKind.Practice,
            StartedAt = at,
            Context = new LapHistoryContext
            {
                Game = game,
                TrackCourse = track,
                CarModel = car,
                CarClass = carClass,
                TrackLengthMeters = TrackLength,
            },
        };

        for (int lap = 1; lap <= 3; lap++)
        {
            session.Laps.Add(new LapHistoryRecord
            {
                LapNumber = lap,
                IsValid = true,
                LapTimeSeconds = 100 + lap,
                ReferenceCurve = new LapReferenceCurve { PositionStep = 0.5, TimesSeconds = [0, 50, 100] },
                TraceId = traced ? LapTraceId.For(id, lap) : null,
            });
        }

        return session;
    }

    private static LapChannelTrace Trace() => BuildTrace(withGear: true);

    private static LapChannelTrace TraceWithoutGear() => BuildTrace(withGear: false);

    private static LapChannelTrace BuildTrace(bool withGear)
    {
        const int count = 201;
        float[] speed = new float[count];
        float[] brake = new float[count];
        float[] throttle = new float[count];
        float[] steering = new float[count];
        float[] gear = new float[count];
        for (int i = 0; i < count; i++)
        {
            double t = i / (double)(count - 1);
            speed[i] = (float)(100 + (200 * t));
            brake[i] = (float)t;
            throttle[i] = (float)(1 - t);
            steering[i] = (float)((2 * t) - 1);
            gear[i] = 4;
        }

        Dictionary<string, float[]> channels = new Dictionary<string, float[]>(StringComparer.Ordinal)
        {
            [LapTraceChannels.SpeedKph] = speed,
            [LapTraceChannels.Brake] = brake,
            [LapTraceChannels.Throttle] = throttle,
            [LapTraceChannels.Steering] = steering,
        };
        if (withGear)
        {
            channels[LapTraceChannels.Gear] = gear;
        }

        return new LapChannelTrace
        {
            PositionStep = 1.0 / (count - 1),
            TrackLengthMeters = TrackLength,
            Channels = channels,
        };
    }

    private sealed class FakeHistory : ILapHistoryStore
    {
        private readonly List<LapHistorySession> _sessions = [];

        public void Add(LapHistorySession session, FakeTraces traces, LapChannelTrace trace)
        {
            this._sessions.Add(session);
            foreach (LapHistoryRecord? lap in session.Laps.Where(lap => lap.TraceId is { Length: > 0 }))
            {
                traces.All[lap.TraceId!] = trace;
            }
        }

        public IReadOnlyList<LapHistorySession> LoadAll() => this._sessions;

        public void Save(LapHistorySession session) => this._sessions.Add(session);

        public void Delete(string sessionId) => this._sessions.RemoveAll(s => s.Id == sessionId);
    }

    private sealed class FakeTraces : ILapTraceStore
    {
        public Dictionary<string, LapChannelTrace> All { get; } = new(StringComparer.Ordinal);

        public void Save(string traceId, LapChannelTrace trace) => this.All[traceId] = trace;

        public LapChannelTrace? Load(string traceId) =>
            this.All.TryGetValue(traceId, out LapChannelTrace? trace) ? trace : null;

        public void Delete(string traceId) => this.All.Remove(traceId);

        public IReadOnlyList<LapTraceInfo> List() =>
            [.. this.All.Select(pair => new LapTraceInfo(pair.Key, 0, Evening))];
    }
}
