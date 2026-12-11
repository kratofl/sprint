using System.Text;
using System.Text.Json;
using Sprint.Contracts;
using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Live;
using Sprint.Desktop.Features.Peer;
using Sprint.Desktop.Features.PitWall;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Games;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The pit wall's parts apart from the socket: blobs over datagrams, the driver's board (start
/// places, radar), the engineer's accumulation (sector bests, lap traces) and the layout rules.
/// </summary>
public sealed class PitWallTests
{
    private static readonly DateTimeOffset T0 = new(2026, 11, 11, 20, 0, 0, TimeSpan.Zero);

    private static readonly string[] Drivers =
    [
        "D. Novak", "R. Lindqvist", "E. Varga", "T. Okafor", "J. Marchetti", "A. Duval",
        "S. Brandt", "M. Haas", "L. Ferreira", "K. Sato", "P. Ivanova", "B. Coleman",
    ];

    [Fact]
    public void ABlobArrivesWholeWhateverTheOrderAndRepeatsOfItsParts()
    {
        byte[] payload = Encoding.UTF8.GetBytes(string.Join(",", Enumerable.Range(0, 4000).Select(index => Guid.NewGuid().ToString("N")[..(index % 30)])));
        IReadOnlyList<PeerBlobMessage> parts = PeerBlobs.Split("board", 7, payload);
        Assert.True(parts.Count > 3);

        PeerBlobAssembler assembler = new();
        byte[]? whole = null;
        foreach (PeerBlobMessage part in parts.Reverse().Prepend(parts[1]))
            whole = assembler.Accept(part) ?? whole;

        Assert.Equal(payload, whole);
        // Once complete, a repeat of the same version is not handed out again.
        Assert.Null(assembler.Accept(parts[0]));
    }

    [Fact]
    public void ANewerVersionDropsTheOneBeingCollectedAndAnOlderOneIsIgnored()
    {
        IReadOnlyList<PeerBlobMessage> old = PeerBlobs.Split("plan", 1, RandomPayload(3000));
        byte[] newer = Encoding.UTF8.GetBytes("{\"id\":\"p2\"}");
        PeerBlobAssembler assembler = new();

        Assert.Null(assembler.Accept(old[0]));
        Assert.Equal(newer, assembler.Accept(PeerBlobs.Split("plan", 2, newer)[0]));
        Assert.All(old.Skip(1), part => Assert.Null(assembler.Accept(part)));
    }

    [Fact]
    public void EverySealedPitWallDatagramFitsOnAnyPath()
    {
        // A full grid with the longest names the game allows, and the busiest radar.
        TelemetryFrame frame = RaceFrame(T0, Grid(60, lapsCompleted: 12, name: new string('W', 32)));
        byte[] board = JsonSerializer.SerializeToUtf8Bytes(new PitWallBoardBuilder().Build(frame, []), PitWallWire.Json);
        PeerRadarMessage radar = new([.. Enumerable.Range(0, PitWallBoardBuilder.RadarCars).Select(id => new PitWallRadarCar(int.MaxValue - id, new string('W', 32), -39.9, -39.9))]);

        IEnumerable<PeerMessage> messages = PeerBlobs.Split("board", long.MaxValue, board).Cast<PeerMessage>()
            .Concat(PeerBlobs.Split("target", long.MaxValue, RandomPayload(40_000)))
            .Append(radar);

        Assert.All(messages, message => Assert.True(PeerMessage.Serialize(message).Length + PeerChannel.Overhead <= 1200, message.GetType().Name));
    }

    [Fact]
    public void AnUnknownMessageTypeFromANewerPeerIsIgnored() =>
        Assert.Null(PeerMessage.Deserialize("{\"type\":\"weather\",\"rain\":1}"u8));

    [Fact]
    public void StartPlacesAreTheGridAndStayWhileThePlacesChange()
    {
        PitWallBoardBuilder builder = new();
        builder.Build(RaceFrame(T0, Grid(3, lapsCompleted: 0)), []);
        IReadOnlyList<FieldCar> later = [.. Grid(3, lapsCompleted: 2).Select(car => car with { Place = 4 - car.Place })];

        PitWallBoard board = builder.Build(RaceFrame(T0.AddMinutes(4), later, sessionTime: 240), []);

        Assert.All(board.Field, car => Assert.Equal(4 - car.Place, car.StartPlace));
        Assert.Equal(1, board.Field[0].Place);
    }

    [Fact]
    public void StartPlacesAreUnknownForARaceJoinedLateAndOutsideARace()
    {
        PitWallBoard late = new PitWallBoardBuilder().Build(RaceFrame(T0, Grid(3, lapsCompleted: 5)), []);
        PitWallBoard practice = new PitWallBoardBuilder().Build(RaceFrame(T0, Grid(3, lapsCompleted: 0)) with
        {
            Session = new SessionInfo { Track = "Spa", SessionType = SessionType.Practice, TrackLengthMeters = 7004 },
        }, []);

        Assert.All(late.Field, car => Assert.Null(car.StartPlace));
        Assert.All(practice.Field, car => Assert.Null(car.StartPlace));
    }

    [Fact]
    public void ARestartedRaceRecordsItsGridAgain()
    {
        PitWallBoardBuilder builder = new();
        builder.Build(RaceFrame(T0, Grid(2, lapsCompleted: 0), sessionTime: 600), []);
        IReadOnlyList<FieldCar> swapped = [.. Grid(2, lapsCompleted: 0).Select(car => car with { Place = 3 - car.Place })];

        PitWallBoard restarted = builder.Build(RaceFrame(T0.AddMinutes(1), swapped, sessionTime: 5), []);

        Assert.All(restarted.Field, car => Assert.Equal(car.Place, car.StartPlace));
    }

    [Fact]
    public void AnImpactSeenHappeningCarriesItsLap()
    {
        PitWallBoardBuilder builder = new();
        TelemetryFrame before = RaceFrame(T0, Grid(1, 3)) with { Damage = new DamageState { LastImpactSessionTime = 100, LastImpactMagnitude = 2 } };
        Assert.Null(builder.Build(before, []).Car.Damage?.LastImpact?.Lap);

        TelemetryFrame hit = before with
        {
            Lap = new LapState { CurrentLap = 9 },
            Damage = new DamageState { Dents = [0, 2, 0, 0, 0, 0, 0, 1], LastImpactSessionTime = 412.5, LastImpactMagnitude = 14.2 },
        };
        PitWallDamage? damage = builder.Build(hit, []).Car.Damage;

        Assert.Equal(new PitWallImpact(412.5, 14.2, 9), damage?.LastImpact);
        Assert.Equal(new[] { 0, 2, 0, 0, 0, 0, 0, 1 }, damage?.Dents);
    }

    [Fact]
    public void RadarPlacesCarsAroundTheDriversHeading()
    {
        // Heading +X (a quarter turn about +Y from -Z): +Z is to the right.
        double half = Math.Sqrt(0.5);
        FieldCar own = Car(1, 1) with { IsPlayer = true, PositionX = 100, PositionZ = 50 };
        TelemetryFrame frame = RaceFrame(T0, [own, Car(2, 2) with { PositionX = 110, PositionZ = 52 }, Car(3, 3) with { PositionX = 300, PositionZ = 50 }]) with
        {
            Car = new CarState { Pose = new CarPose { OrientationY = (float)-half, OrientationW = (float)half } },
        };

        PitWallRadarCar alongside = Assert.Single(PitWallBoardBuilder.Radar(frame));

        Assert.Equal(2, alongside.Id);
        Assert.Equal(10, alongside.Ahead, precision: 1);
        Assert.Equal(2, alongside.Right, precision: 1);
    }

    [Fact]
    public void MovesCarryACarOnBetweenScoresAcrossTheLineAndHoldOneThatStoodStill()
    {
        PitWallMover mover = new();
        FieldCar runner = Car(1, 1) with { LapDistanceMeters = 6994, PositionX = 0 };
        FieldCar parked = Car(2, 2) with { LapDistanceMeters = 100, PositionX = 50 };
        mover.Build(RaceFrame(T0, [runner, parked]), []);

        // 16 m in 0.2 s on the game's clock across the line (7004 m): 80 m/s, though the score was
        // noticed 30 ms late. The parked car scores where it was.
        IReadOnlyList<FieldCar> scored = [runner with { LapDistanceMeters = 6, PositionX = 16 }, parked];
        mover.Build(RaceFrame(T0.AddMilliseconds(230), scored, sessionTime: 30.2), []);
        PitWallMoves later = mover.Build(RaceFrame(T0.AddMilliseconds(330), scored, sessionTime: 30.2), []);
        PitWallMoves longAfter = mover.Build(RaceFrame(T0.AddSeconds(5), scored, sessionTime: 30.2), []);

        Assert.Equal([new PitWallMove(1, Math.Round(14 / 7004.0, 4), 24, 0), new PitWallMove(2, Math.Round(100 / 7004.0, 4), 50, 0)], later.Field);
        // Carried no further than Ahead past the last score.
        Assert.Equal(Math.Round((6 + (80 * PitWallMover.Ahead.TotalSeconds)) / 7004, 4), longAfter.Field[0].LapFraction);
    }

    [Fact]
    public void MovesTakeOurOwnCarFromItsTelemetry()
    {
        FieldCar own = Car(1, 1) with { IsPlayer = true, LapDistanceMeters = 700, PositionX = 10, PositionZ = 20 };
        TelemetryFrame frame = RaceFrame(T0, [own]) with
        {
            Lap = new LapState { TrackPosition = 0.25f },
            Car = new CarState { Pose = new CarPose { PositionX = 12.34, PositionZ = 21 } },
        };

        PitWallMoves moves = new PitWallMover().Build(frame, []);

        Assert.Equal([new PitWallMove(1, 0.25, 12.3, 21)], moves.Field);
        Assert.Equal(4, moves.Tyres.Count);
    }

    [Fact]
    public void EachTyreCarriesItsFlatSpotOverTheWire()
    {
        byte[] wire = JsonSerializer.SerializeToUtf8Bytes(new PitWallMover().Build(RaceFrame(T0, [Car(1, 1)]), [new FlatSpot(TirePosition.FrontRight, 8.9, 4, 3.1)]), PitWallWire.Json);

        PitWallMoves? moves = PitWallWire.ReadMoves(wire);

        Assert.NotNull(moves);
        Assert.Equal(new double?[] { 0, 8.9, 0, 0 }, moves.Tyres.Select(tyre => tyre.FlatSpot));
    }

    [Fact]
    public void TheEngineerHandsOutMovesOnlyWhileTheyAreFresh()
    {
        PitWallAccumulator wall = new();
        PitWallMoves moves = new([new PitWallMove(7, 0.5, 1, 2)], []);
        wall.Moves(moves, T0);
        Assert.Same(PitWallMoves.Empty, wall.Moves(T0));

        wall.Board(new PitWallBoardBuilder().Build(RaceFrame(T0, Grid(2, lapsCompleted: 1)), []), T0);
        wall.Moves(moves, T0);

        Assert.Same(moves, wall.Moves(T0.AddMilliseconds(500)));
        Assert.Same(PitWallMoves.Empty, wall.Moves(T0 + PitWallAccumulator.RadarLife + TimeSpan.FromMilliseconds(1)));
    }

    [Fact]
    public void TheEngineerKeepsEachCarsBestSectors()
    {
        PitWallAccumulator wall = new();
        wall.Board(Board(Entry(5, 1) with { LastSectors = [30.2, 41.0, null] }), T0);
        wall.Board(Board(Entry(5, 1) with { LastSectors = [30.5, 40.1, 33.3] }), T0.AddMinutes(2));

        PitWallCar car = Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Field);

        Assert.Equal(new double?[] { 30.2, 40.1, 33.3 }, car.BestSectors);
        Assert.Equal(new double?[] { 30.5, 40.1, 33.3 }, car.LastSectors);
    }

    [Fact]
    public void AnotherTrackStartsTheBestsOver()
    {
        PitWallAccumulator wall = new();
        wall.Board(Board(Entry(5, 1) with { LastSectors = [30.2, 41.0, 33.0] }), T0);
        wall.Board(Board(Entry(5, 1) with { LastSectors = [31.0, 42.0, 34.0] }) with { Session = new PitWallSession { Track = "Monza", SessionType = SessionType.Race } }, T0);

        Assert.Equal(new double?[] { 31.0, 42.0, 34.0 }, Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Field).BestSectors);
    }

    [Fact]
    public void TheFirstRacingLapCountsThoughLmuNumbersItZero()
    {
        PitWallAccumulator wall = new();
        wall.Sample(new LiveSample { Lap = 0, TrackPosition = 0.4, SpeedKph = 250 });
        Assert.Single(wall.Trace(PitWallTraceLap.Current).Distance);

        Drive(wall, lap: 0, lapTime: 131.0, valid: true);

        Assert.Equal(0, wall.Trace(PitWallTraceLap.Last).Lap);
        Assert.Equal(131.0, wall.Trace(PitWallTraceLap.Best).LapTime);
    }

    [Fact]
    public void LapTracesFollowTheSamplesByTrackPosition()
    {
        PitWallAccumulator wall = new();
        Drive(wall, lap: 1, lapTime: 125.0, valid: true);
        Drive(wall, lap: 2, lapTime: 123.5, valid: false);
        Drive(wall, lap: 3, lapTime: 124.0, valid: true);
        wall.Sample(new LiveSample { Lap = 4, TrackPosition = 0.0001, LastLapTime = 124.0, SpeedKph = 80 });

        PitWallTrace last = wall.Trace(PitWallTraceLap.Last);
        PitWallTrace best = wall.Trace(PitWallTraceLap.Best);
        PitWallTrace current = wall.Trace(PitWallTraceLap.Current);

        Assert.Equal(3, last.Lap);
        Assert.Equal(124.0, last.LapTime);
        // Lap 2 was quicker but invalid.
        Assert.Equal(3, best.Lap);
        Assert.Equal(124.0, best.LapTime);
        Assert.InRange(last.Distance.Count, 300, PitWallLapTraces.Points);
        Assert.Equal(last.Distance.Order(), last.Distance);
        Assert.All(new[] { last.Speed, last.Throttle, last.Brake, last.Steering }, channel => Assert.Equal(last.Distance.Count, channel.Count));
        Assert.Equal(4, current.Lap);
        Assert.Single(current.Distance);
        Assert.Equal(PitWallTrace.Empty, wall.Trace(PitWallTraceLap.Target));
    }

    [Fact]
    public void ANewLapStartsAtTheLineThoughItsFirstSamplesStillSayTheLastLapsPosition()
    {
        PitWallAccumulator wall = new();
        for (int index = 0; index < 1000; index++)
            wall.Sample(new LiveSample { Lap = 1, TrackPosition = index / 1000.0, SpeedKph = 200 });

        // LMU's lap number ticks over before the track position wraps.
        foreach (double position in new[] { 0.998, 0.999, 0.002, 0.01 })
            wall.Sample(new LiveSample { Lap = 2, TrackPosition = position, SpeedKph = 200 });

        PitWallTrace current = wall.Trace(PitWallTraceLap.Current);
        Assert.Equal(2, current.Lap);
        Assert.Equal([0.002, 0.01], current.Distance);
    }

    [Fact]
    public void TheSectorLinesAreNarrowedDownFromCarsCrossingThem()
    {
        PitWallAccumulator wall = new();
        wall.Board(Board(Entry(1, 1) with { Sector = 1, LapFraction = 0.30 }, Entry(2, 2) with { Sector = 2, LapFraction = 0.60 }), T0);
        Assert.Null(wall.State(T0)!.SectorStarts);

        // Car 1 crosses the first line between 0.30 and 0.36, car 2 the second between 0.60 and 0.66.
        wall.Board(Board(Entry(1, 1) with { Sector = 2, LapFraction = 0.36 }, Entry(2, 2) with { Sector = 3, LapFraction = 0.66 }), T0);
        Assert.Equal([0.33, 0.63], wall.State(T0)!.SectorStarts!);

        // Another crossing of the first line, between 0.32 and 0.38, narrows it to 0.32–0.36.
        wall.Board(Board(Entry(1, 1) with { Sector = 1, LapFraction = 0.32 }, Entry(2, 2) with { Sector = 3, LapFraction = 0.70 }), T0);
        wall.Board(Board(Entry(1, 1) with { Sector = 2, LapFraction = 0.38 }, Entry(2, 2) with { Sector = 3, LapFraction = 0.75 }), T0);
        Assert.Equal([0.34, 0.63], wall.State(T0)!.SectorStarts!);
    }

    [Fact]
    public void PressuresAreKeptPerLapAndAPitStopStartsANewStint()
    {
        PitWallAccumulator wall = new();
        foreach ((int laps, int stops, double kpa) in new[] { (3, 0, 170.0), (4, 0, 172.0), (5, 0, 173.0), (5, 1, 165.0), (6, 1, 168.0) })
            wall.Board(Board(Entry(1, 1) with { IsPlayer = true, LapsCompleted = laps, PitStops = stops }) with { Car = Status(kpa) }, T0);

        PitWallLapPressures lap = Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Pressures);

        Assert.Equal(new PitWallLapPressures(6, 168, 168, 168, 168), lap);
    }

    [Fact]
    public void ACarStandingOnTrackWhileRacingIsStoppedAndRaceControlSaysSo()
    {
        PitWallAccumulator wall = new();
        PitWallCar standing = Entry(5, 4) with { LapFraction = 0.4, Sector = 2, LapsCompleted = 30, Driver = "J. Marchetti" };
        // The grid stands still before the start without anyone being stopped.
        wall.Board(At(80, SessionPhase.Formation, standing), T0);
        wall.Board(At(95, SessionPhase.Formation, standing), T0);
        Assert.False(Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Field).Stopped);

        wall.Board(At(100, SessionPhase.Green, standing), T0);
        wall.Board(At(105, SessionPhase.Green, standing with { LapFraction = 0.4002 }), T0);
        Assert.False(Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Field).Stopped);

        wall.Board(At(111, SessionPhase.Green, standing), T0);
        PitWallState state = Assert.IsType<PitWallState>(wall.State(T0));

        Assert.True(Assert.Single(state.Field).Stopped);
        Assert.Equal(new PitWallEvent(111, PitWallEventKind.CarStopped, 5, "J. Marchetti", "", 2, 31), state.RaceControl[^1]);
    }

    [Fact]
    public void RaceControlListsFlagsYellowsPenaltiesAndRetirementsAsTheyChange()
    {
        PitWallAccumulator wall = new();
        // Penalties and retirements already there when the engineer joins are not news.
        wall.Board(At(10, SessionPhase.Green, Entry(3, 1) with { Penalties = 1, LapFraction = 0.1 }, Entry(4, 2)), T0);
        wall.Board(At(20, SessionPhase.Green, Entry(3, 1) with { Penalties = 2, LapFraction = 0.2 }, Entry(4, 2) with { FinishStatus = FinishStatus.Dnf }) with
        {
            Session = new PitWallSession { Track = "Spa", SessionType = SessionType.Race, Elapsed = 20, Phase = SessionPhase.Green, YellowSectors = [false, true, false] },
        }, T0);
        wall.Board(At(30, SessionPhase.FullCourseYellow, Entry(3, 1) with { Penalties = 1, LapFraction = 0.3 }, Entry(4, 2) with { FinishStatus = FinishStatus.Dnf }), T0);

        IReadOnlyList<PitWallEvent> feed = Assert.IsType<PitWallState>(wall.State(T0)).RaceControl;

        Assert.Equal(
            [
                (20.0, PitWallEventKind.SectorYellow, (int?)null, (int?)2),
                (20.0, PitWallEventKind.Penalty, 3, null),
                (20.0, PitWallEventKind.Retired, 4, null),
                (30.0, PitWallEventKind.FullCourseYellow, null, null),
                (30.0, PitWallEventKind.SectorClear, null, 2),
                (30.0, PitWallEventKind.PenaltyServed, 3, null),
            ],
            feed.Select(entry => (entry.Time, entry.Kind, entry.CarId, entry.Sector)));
    }

    [Fact]
    public void APitStopsLossIsMeasuredFromTheStopsSeen()
    {
        PitWallAccumulator wall = new();
        PitWallCar ours = Entry(1, 1) with { IsPlayer = true, CarClass = "LMP2", LapFraction = 0.5 };
        PitWallCar theirs = Entry(7, 2) with { CarClass = "LMP2", BestLap = 120 };
        wall.Board(At(1000, SessionPhase.Green, ours, theirs with { LapFraction = 0.95 }), T0);
        wall.Board(At(1001, SessionPhase.Green, ours, theirs with { LapFraction = 0.96, InPit = true, PitState = PitState.Entering }), T0);
        wall.Board(At(1010, SessionPhase.Green, ours, theirs with { LapFraction = 0.98, InPit = true, PitState = PitState.Stopped }), T0);
        wall.Board(At(1040, SessionPhase.Green, ours, theirs with { LapFraction = 0.98, InPit = true, PitState = PitState.Exiting }), T0);
        wall.Board(At(1050, SessionPhase.Green, ours, theirs with { LapFraction = 0.02 }), T0);

        // In the lane 49 s, 30 of them standing, and the 0.06 of a lap it covered takes 7.2 s on track.
        Assert.Equal(new PitWallPitLoss(11.8, 1, 30, 1, StandingFromOwn: false), Assert.IsType<PitWallState>(wall.State(T0)).PitLoss);
    }

    [Fact]
    public void UntilAStopIsMeasuredTheWallHasTheTracksTypicalLossForOurClass()
    {
        PitWallAccumulator wall = new();
        PitWallSession lmu = new() { Game = "LeMansUltimate", Track = "Circuit de la Sarthe", SessionType = SessionType.Race, TrackLengthMeters = 13626, Phase = SessionPhase.Green };
        TypicalPitLoss typical = Assert.IsType<TypicalPitLoss>(GamePitLossCatalog.Typical("LeMansUltimate", "Circuit de la Sarthe", "LMP2"));
        PitWallCar ours = Entry(1, 1) with { IsPlayer = true, CarClass = "LMP2", LapFraction = 0.5 };
        PitWallCar theirs = Entry(7, 2) with { CarClass = "LMP2", BestLap = 120 };
        void Send(double elapsed, PitWallCar car) => wall.Board(new PitWallBoard(lmu with { Elapsed = elapsed }, [ours, car], new PitWallCarStatus()), T0);

        Send(1000, theirs with { LapFraction = 0.95 });
        PitWallPitLoss before = Assert.IsType<PitWallState>(wall.State(T0)).PitLoss;
        Assert.Equal((typical, typical.Lane + typical.Standing), (before.Typical, before.Seconds));

        Send(1001, theirs with { LapFraction = 0.96, InPit = true, PitState = PitState.Entering });
        Send(1010, theirs with { LapFraction = 0.98, InPit = true, PitState = PitState.Stopped });
        Send(1040, theirs with { LapFraction = 0.98, InPit = true, PitState = PitState.Exiting });
        Send(1050, theirs with { LapFraction = 0.02 });

        // The stop measured above: 11.8 s in the lane and 30 s standing.
        PitWallPitLoss after = Assert.IsType<PitWallState>(wall.State(T0)).PitLoss;
        Assert.Equal((null, 41.8), (after.Typical, after.Seconds));
    }

    [Fact]
    public void RadarGoesQuietWhenItStopsArriving()
    {
        PitWallAccumulator wall = new();
        wall.Board(Board(Entry(1, 1)), T0);
        wall.Radar([new PitWallRadarCar(2, "R. Lindqvist", 2, 1)], T0);

        Assert.Single(Assert.IsType<PitWallState>(wall.State(T0.AddMilliseconds(500))).Radar);
        Assert.Empty(Assert.IsType<PitWallState>(wall.State(T0.AddSeconds(2))).Radar);
    }

    [Fact]
    public void AStoredLapIsThinnedToTheTracePointBudget()
    {
        LapChannelTraceFixture stored = new(2001);

        PitWallTrace? trace = PitWallPlanShare.FromStored(stored.Trace, 12, 124.25);

        Assert.NotNull(trace);
        Assert.InRange(trace.Distance.Count, 500, PitWallLapTraces.Points);
        Assert.Equal(0, trace.Distance[0]);
        Assert.Equal(12, trace.Lap);
        Assert.Equal(124.25, trace.LapTime);
    }

    [Fact]
    public void TheDefaultLayoutIsValidAndCoversTheMockups()
    {
        Assert.Null(PitWallLayouts.Check(PitWallLayouts.Default));
        Assert.Equal(new[] { "Race", "Car", "Traces" }, PitWallLayouts.Default.Pages.Select(page => page.Name));
        Assert.Equal(PitWallLayouts.Kinds.Order(), PitWallLayouts.Default.Pages.SelectMany(page => page.Tiles).SelectMany(tile => tile.Layers).Distinct().Order());
    }

    [Theory]
    [InlineData("""{"pages":[]}""", "1 to 12 pages")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing"],"x":0,"y":0,"w":6,"h":4},{"id":"t2","layers":["track"],"x":5,"y":3,"w":2,"h":2}]}]}""", "overlaps")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["weather"],"x":0,"y":0,"w":1,"h":1}]}]}""", "unknown tile kind")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing"],"x":10,"y":0,"w":3,"h":1}]}]}""", "12×8")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing","radar"],"x":0,"y":0,"w":1,"h":1,"cycleSeconds":2}]}]}""", "3 to 120 seconds")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[]},{"id":"a","name":"B","tiles":[]}]}""", "used twice")]
    [InlineData("""{"pages":[{"id":"a","name":"   ","tiles":[]}]}""", "1 to 40 characters")]
    [InlineData("""{"pages":[{"id":"a","name":"This page name is far too long to fit a tab","tiles":[]}]}""", "1 to 40 characters")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing","radar","track","fuel","stint","tyres","damage"],"x":0,"y":0,"w":1,"h":1}]}]}""", "1 to 6 layers")]
    [InlineData("""{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing"],"x":0,"y":0,"w":1,"h":1,"timingColumns":"driver"}]}]}""", "list of column ids")]
    public void AnInvalidLayoutIsRefusedWithTheReason(string json, string reason)
    {
        using JsonDocument document = JsonDocument.Parse(json);

        Assert.False(PitWallLayouts.TryParse(document.RootElement, null, out _, out string error));
        Assert.Contains(reason, error, StringComparison.Ordinal);
    }

    [Fact]
    public void ASessionTileFromBeforeTheStripIsDroppedNotRefused()
    {
        // A session-only tile goes; a stack keeps its other layers.
        using JsonDocument document = JsonDocument.Parse(
            """{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["session"],"x":0,"y":0,"w":12,"h":1},{"id":"t2","layers":["session","radar"],"x":0,"y":1,"w":3,"h":3}]}]}""");

        Assert.True(PitWallLayouts.TryParse(document.RootElement, null, out PitWallLayout layout, out string error), error);

        PitWallTile tile = Assert.Single(Assert.Single(layout.Pages).Tiles);
        Assert.Equal("t2", tile.Id);
        Assert.Equal(new[] { "radar" }, tile.Layers);
    }

    [Fact]
    public void TimingColumnsAreTidiedRatherThanCostingTheLayout()
    {
        // A column from a newer Sprint and a repeat are dropped; a list without Driver, or none,
        // is the default set.
        using JsonDocument document = JsonDocument.Parse(
            """{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["timing"],"x":0,"y":0,"w":3,"h":4,"timingColumns":["place","fuelLeft","driver","gap","place"]},{"id":"t2","layers":["timing"],"x":3,"y":0,"w":3,"h":4,"timingColumns":["place","gap"]},{"id":"t3","layers":["timing"],"x":6,"y":0,"w":6,"h":4}]}]}""");

        Assert.True(PitWallLayouts.TryParse(document.RootElement, null, out PitWallLayout layout, out string error), error);

        PitWallPage page = Assert.Single(layout.Pages);
        Assert.Equal(new[] { "place", "driver", "gap" }, page.Tiles[0].TimingColumns);
        Assert.Null(page.Tiles[1].TimingColumns);
        Assert.Null(page.Tiles[2].TimingColumns);
    }

    [Fact]
    public void ALayoutFromANewerSprintIsSetAsideNotOverwrittenByTheDefault()
    {
        // A tile kind this build has never heard of: the default stands in, and moving the
        // window afterwards must not cost the newer build its layout.
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            string path = Path.Combine(root, PitWallLayoutStore.FileName);
            string newer = """{"pages":[{"id":"a","name":"A","tiles":[{"id":"t1","layers":["weatherRadar"],"x":0,"y":0,"w":2,"h":2}]}]}""";
            File.WriteAllText(path, newer);

            PitWallLayoutStore store = new(root);
            Assert.Equal(PitWallLayouts.Default.Pages.Count, store.Layout.Pages.Count);
            Assert.True(store.TryPlace(PitWallWindow.Main, null, new PitWallBounds(0, 0, 1920, 1080), out string error), error);

            string keptAt = Assert.Single(Directory.GetFiles(root, PitWallLayoutStore.FileName + ".*.unreadable"));
            Assert.Equal(newer, File.ReadAllText(keptAt));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ALayoutIsKeptAcrossARestartWithItsWindows()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            PitWallLayoutStore store = new(root);
            string json = """{"pages":[{"id":"strategy","name":"Strategy","detached":true,"tiles":[{"id":"s1","layers":["fuel","stint","timing"],"x":0,"y":0,"w":6,"h":4,"cycleSeconds":10,"pauseOnHover":true,"jumpRadar":false,"jumpDamage":true,"detached":false,"bounds":null,"timingColumns":["classPlace","driver","gap"]}]}]}""";
            using JsonDocument document = JsonDocument.Parse(json);
            Assert.True(store.TrySave(document.RootElement, out string error), error);
            Assert.True(store.TryPlace(PitWallWindow.Page, "strategy", new PitWallBounds(1920, 0, 1280, 720), out error), error);
            Assert.True(store.TryPlace(PitWallWindow.Main, null, new PitWallBounds(0, 0, 1920, 1080), out error), error);
            Assert.False(store.TryPlace(PitWallWindow.Tile, "nope", new PitWallBounds(0, 0, 10, 10), out _));

            PitWallLayout reloaded = new PitWallLayoutStore(root).Layout;

            PitWallPage page = Assert.Single(reloaded.Pages);
            Assert.Equal(new PitWallBounds(1920, 0, 1280, 720), page.Bounds);
            Assert.Equal(new PitWallBounds(0, 0, 1920, 1080), reloaded.MainBounds);
            PitWallTile tile = Assert.Single(page.Tiles);
            Assert.Equal(new[] { "fuel", "stint", "timing" }, tile.Layers);
            Assert.Equal(new[] { "classPlace", "driver", "gap" }, tile.TimingColumns);
            Assert.Equal(10, tile.CycleSeconds);
            Assert.True(tile.PauseOnHover && tile.JumpDamage && !tile.JumpRadar);

            store.Reset();
            Assert.Equal(
                PitWallLayouts.Default.Pages.SelectMany(defaultPage => defaultPage.Tiles).Select(defaultTile => defaultTile.Id),
                new PitWallLayoutStore(root).Layout.Pages.SelectMany(resetPage => resetPage.Tiles).Select(resetTile => resetTile.Id));
            Assert.Equal(new PitWallBounds(0, 0, 1920, 1080), store.Layout.MainBounds);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AnUnreadableLayoutFileIsTheDefault()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            File.WriteAllText(Path.Combine(root, PitWallLayoutStore.FileName), "{ not json");

            Assert.Same(PitWallLayouts.Default, new PitWallLayoutStore(root).Layout);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AFinishedLapStillReportingThePreviousLapsTimeTakesItsOwnRunningTime()
    {
        PitWallAccumulator wall = new();
        for (int index = 0; index < 2500; index++)
            wall.Sample(new LiveSample { Lap = 2, TrackPosition = index / 2500.0, CurrentLapTime = 124.3 * index / 2500, LastLapTime = 124.6 });

        // The lap number moved on, but the game has not published lap 2's time yet.
        wall.Sample(new LiveSample { Lap = 3, TrackPosition = 0, LastLapTime = 124.6 });

        Assert.Equal(Math.Round(124.3 * 2499 / 2500, 3), wall.Trace(PitWallTraceLap.Last).LapTime);
    }

    [Fact]
    public void EnergyKeepsTheScaleItStartedTheSessionWith()
    {
        PitWallBoardBuilder builder = new();
        TelemetryFrame full = RaceFrame(T0, Grid(1, 3)) with { Energy = new EnergyState { VirtualEnergy = 50, StateOfCharge = 0.6f } };
        Assert.Equal(0.5, builder.Build(full, []).Car.VirtualEnergy);

        PitWallCarStatus low = builder.Build(full with { Energy = new EnergyState { VirtualEnergy = 0.8f, StateOfCharge = 0.6f } }, []).Car;

        Assert.Equal(0.008, low.VirtualEnergy ?? 0, precision: 4);
        Assert.Equal(0.6, low.Battery ?? 0, precision: 4);
    }

    [Fact]
    public void AnUnknownBlobKindIsDropped() =>
        Assert.Null(new PeerBlobAssembler().Accept(PeerBlobs.Split("weather", 1, "{}"u8)[0]));

    [Fact]
    public void RadarWithLongNonAsciiNamesStillFitsOneDatagramNearestFirst()
    {
        string name = string.Concat(Enumerable.Repeat("Žćđš", 8));
        IReadOnlyList<PitWallRadarCar> nearestFirst = [.. Enumerable.Range(0, PitWallBoardBuilder.RadarCars)
            .Select(id => new PitWallRadarCar(int.MaxValue - id, name[..PitWallBoardBuilder.RadarNameLength], -10 - id, -39.9))];

        PeerRadarMessage radar = PeerRadarMessage.Fitting(nearestFirst);

        Assert.True(PeerMessage.Serialize(radar).Length + PeerChannel.Overhead <= 1200);
        Assert.InRange(radar.Cars.Count, 1, nearestFirst.Count - 1);
        Assert.Equal(nearestFirst.Take(radar.Cars.Count), radar.Cars);
    }

    [Fact]
    public void RadarCutsLongNames()
    {
        FieldCar own = Car(1, 1) with { IsPlayer = true };
        TelemetryFrame frame = RaceFrame(T0, [own, Car(2, 2) with { Driver = new string('W', 32), PositionX = 3 }]) with
        {
            Car = new CarState { Pose = new CarPose() },
        };

        Assert.Equal(PitWallBoardBuilder.RadarNameLength, Assert.Single(PitWallBoardBuilder.Radar(frame)).Driver.Length);
    }

    [Fact]
    public void ABoardWithoutATrackKeepsWhatTheSessionGathered()
    {
        PitWallAccumulator wall = new();
        wall.Board(Board(Entry(5, 1) with { LastSectors = [30.2, 41.0, 33.0] }), T0);

        wall.Board(Board(Entry(5, 1)) with { Session = new PitWallSession { Track = "", SessionType = SessionType.Unknown } }, T0);

        Assert.Equal(new double?[] { 30.2, 41.0, 33.0 }, Assert.Single(Assert.IsType<PitWallState>(wall.State(T0)).Field).BestSectors);
    }

    [Fact]
    public void TheSharedPlanCarriesTheRaceFuelThePlannerShows()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            SessionPlannerService planner = new(new LocalSessionPlanStore(root));
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest
            {
                Name = "Spa 6 Hours",
                Game = "LeMansUltimate",
                Car = "Porsche 963",
                Track = "Spa",
                RaceLengthFormat = RaceLengthFormat.LapBased,
                RaceLengthValue = 40,
                FuelReserveLaps = 1,
            });
            planner.Arm(plan.Id);
            FixedFuelHistory history = new(new FuelHistoryFigures(125, 20, 3.0, 20, 60));
            PitWallPlanShare share = new(planner, new OneTraceStore(), history);

            PitWallShare? shared = share.Snapshot(InRace(), sharing: true);

            Assert.NotNull(shared);
            using JsonDocument json = JsonDocument.Parse(shared.PlanJson);
            Assert.Equal(plan.Id, json.RootElement.GetProperty("id").GetString());
            JsonElement fuel = json.RootElement.GetProperty("raceFuel");
            RaceFuelEstimate expected = RaceFuelEstimate.For(plan, history.Figures);
            Assert.Equal(expected.Laps, fuel.GetProperty("laps").GetInt32());
            Assert.Equal(expected.Stints!.LapsPerStint, fuel.GetProperty("stints").GetProperty("lapsPerStint").GetInt32());
            Assert.Equal(expected.Stints.Liters.Count, fuel.GetProperty("stints").GetProperty("liters").GetArrayLength());
            Assert.Equal("History", fuel.GetProperty("fuelPerLap").GetProperty("source").GetString());
            Assert.Equal(new PlanContext("LeMansUltimate", "Porsche 963", "Spa"), history.AskedFor);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void WithoutATankInTheHistoryTheSharedStintsUseTheLiveCars()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            SessionPlannerService planner = new(new LocalSessionPlanStore(root));
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest
            {
                Name = "Spa 6 Hours",
                Game = "LeMansUltimate",
                Car = "Porsche 963",
                Track = "Spa",
                RaceLengthFormat = RaceLengthFormat.LapBased,
                RaceLengthValue = 40,
                FuelReserveLaps = 1,
            });
            planner.Arm(plan.Id);
            // The plan's car is spelled unlike any recorded drive: lap time and fuel, but no tank.
            FixedFuelHistory history = new(new FuelHistoryFigures(125, 20, 3.0, 20, null));
            PitWallPlanShare share = new(planner, new OneTraceStore(), history);

            using JsonDocument withoutTank = JsonDocument.Parse(share.Snapshot(InRace(), sharing: true)!.PlanJson);
            Assert.Equal(JsonValueKind.Null, withoutTank.RootElement.GetProperty("raceFuel").GetProperty("stints").ValueKind);

            using JsonDocument live = JsonDocument.Parse(share.Snapshot(InRace(tank: 90), sharing: true)!.PlanJson);
            JsonElement fuel = live.RootElement.GetProperty("raceFuel");
            // 41 laps at 3 L on a 90 L tank: 30 laps a stint.
            Assert.Equal(90, fuel.GetProperty("tankLiters").GetDouble());
            Assert.Equal(30, fuel.GetProperty("stints").GetProperty("lapsPerStint").GetInt32());
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void APlanThatIsNotSharedIsNamedWithoutWorkingOutItsFuel()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            SessionPlannerService planner = new(new LocalSessionPlanStore(root));
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest { Name = "Spa 6 Hours", Game = "LeMansUltimate", Car = "Porsche 963", Track = "Spa" });
            planner.Arm(plan.Id);
            FixedFuelHistory history = new(new FuelHistoryFigures(125, 20, 3.0, 20, 60));
            PitWallPlanShare share = new(planner, new OneTraceStore(), history);

            PitWallShare? offer = share.Snapshot(InRace(), sharing: false);

            Assert.Equal("Spa 6 Hours", offer?.PlanName);
            Assert.Null(history.AskedFor);
            using JsonDocument json = JsonDocument.Parse(offer!.PlanJson);
            Assert.False(json.RootElement.TryGetProperty("raceFuel", out _));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AMissingTargetTraceIsReadAgainAfterTheRetry()
    {
        string root = Path.Combine(Path.GetTempPath(), "Sprint.PitWallTests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            SessionPlannerService planner = new(new LocalSessionPlanStore(root));
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest { Name = "Spa 6 Hours", Game = "LeMansUltimate", Car = "Porsche 963", Track = "Spa" });
            plan.SetLapTimeTarget(SegmentKind.Race, new PlanTarget { LapSessionId = "s1", LapNumber = 4, LapTimeSeconds = 124.5 });
            planner.UpdatePlan(plan);
            planner.Arm(plan.Id);
            OneTraceStore store = new();
            DateTimeOffset now = T0;
            PitWallPlanShare share = new(planner, store, NoFuelHistorySource.Instance, () => now);

            Assert.Null(share.Snapshot(InRace(), sharing: true)?.Target);
            store.Trace = new LapChannelTraceFixture(800).Trace;
            now += TimeSpan.FromSeconds(5);
            Assert.Null(share.Snapshot(InRace(), sharing: true)?.Target);
            now += PitWallPlanShare.MissingRetry;

            Assert.Equal(4, share.Snapshot(InRace(), sharing: true)?.Target?.Lap);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    /// <summary>One lap at 20 Hz: 2500 samples round the track, the last one's running time is the lap time.</summary>
    private static void Drive(PitWallAccumulator wall, int lap, double lapTime, bool valid)
    {
        const int samples = 2500;
        for (int index = 0; index < samples; index++)
        {
            double position = index / (double)samples;
            wall.Sample(new LiveSample
            {
                Lap = lap,
                TrackPosition = position,
                CurrentLapTime = lapTime * position,
                LastLapTime = lap > 1 ? 120 : 0,
                LapValid = valid || index < samples / 2,
                SpeedKph = 100 + (100 * position),
                Throttle = position,
            });
        }

        wall.Sample(new LiveSample { Lap = lap + 1, TrackPosition = 0, LastLapTime = lapTime });
    }

    private static byte[] RandomPayload(int length)
    {
        byte[] bytes = new byte[length];
        new Random(length).NextBytes(bytes);
        return bytes;
    }

    private static TelemetryFrame RaceFrame(DateTimeOffset at, IReadOnlyList<FieldCar> field, double sessionTime = 30) => new()
    {
        Timestamp = at,
        Session = new SessionInfo { Track = "Spa", SessionType = SessionType.Race, TrackLengthMeters = 7004, SessionTime = sessionTime, InCar = true },
        Field = field,
    };

    /// <summary>The driver's newest frame for the plan share: a race, in a car with <paramref name="tank"/>.</summary>
    private static TelemetryFrame InRace(float? tank = null) => new()
    {
        Session = new SessionInfo { SessionType = SessionType.Race },
        Car = new CarState { FuelCapacityLiters = tank },
    };

    private static IReadOnlyList<FieldCar> Grid(int cars, int lapsCompleted, string? name = null) =>
        [.. Enumerable.Range(1, cars).Select(place => Car(place * 7, place) with
        {
            Driver = name ?? Drivers[(place - 1) % Drivers.Length],
            Car = name ?? $"Team {place} #{place}",
            LapsCompleted = lapsCompleted,
            LapDistanceMeters = 7004 - (place * 15),
            LastLapSector1 = 35.123,
            LastLapSector2 = 54.456,
            LastLapSector3 = 35.789,
            Compound = "Medium",
        })];

    private static FieldCar Car(int id, int place) => new()
    {
        Id = id,
        Driver = Drivers[(place - 1) % Drivers.Length],
        Car = $"#{id}",
        CarClass = "Hypercar",
        Place = place,
        ClassPlace = place,
    };

    [Theory]
    [InlineData("Hyper", "Porsche Penske Motorsport #6:LM", "HYP")]
    [InlineData("GT3", "Manthey #92", "LMGT3")]
    [InlineData("LMP2_ELMS", "Algarve Pro Racing #25", "LMP2 ELMS")]
    [InlineData("LMP2", "Algarve Pro Racing #25:ELMS25", "LMP2 ELMS")]
    [InlineData("LMP2", "United Autosports #22:LM", "LMP2")]
    public void ACarOnTheWallCarriesItsClassTag(string carClass, string car, string tag)
    {
        Assert.Equal(tag, (Entry(1, 1) with { CarClass = carClass, Car = car }).ClassTag);
    }

    private static PitWallCar Entry(int id, int place) => new() { Id = id, Place = place };

    private static PitWallBoard Board(params PitWallCar[] field) =>
        new(new PitWallSession { Track = "Spa", SessionType = SessionType.Race }, field, new PitWallCarStatus());

    private static PitWallBoard At(double elapsed, SessionPhase phase, params PitWallCar[] field) =>
        new(new PitWallSession { Track = "Spa", SessionType = SessionType.Race, TrackLengthMeters = 7004, Elapsed = elapsed, Phase = phase }, field, new PitWallCarStatus());

    private static PitWallCarStatus Status(double kpa) => new()
    {
        Tyres = [.. new[] { TirePosition.FrontLeft, TirePosition.FrontRight, TirePosition.RearLeft, TirePosition.RearRight }
            .Select(position => new PitWallTyre { Position = position, PressureKPa = kpa })],
    };

    /// <summary>A stored lap with every default channel on a grid of <c>samples</c> points.</summary>
    private sealed class LapChannelTraceFixture
    {
        public LapChannelTraceFixture(int samples)
        {
            float[] Ramp() => [.. Enumerable.Range(0, samples).Select(index => index / (float)samples)];
            this.Trace = new LapChannelTrace
            {
                PositionStep = 1.0 / (samples - 1),
                Channels = new Dictionary<string, float[]>(StringComparer.Ordinal)
                {
                    [LapTraceChannels.SpeedKph] = Ramp(),
                    [LapTraceChannels.Throttle] = Ramp(),
                    [LapTraceChannels.Brake] = Ramp(),
                    [LapTraceChannels.Steering] = Ramp(),
                },
            };
        }

        public LapChannelTrace Trace { get; }
    }

    /// <summary>A trace store holding at most one trace, handed out for any id.</summary>
    private sealed class OneTraceStore : ILapTraceStore
    {
        public LapChannelTrace? Trace { get; set; }

        public void Save(string traceId, LapChannelTrace trace) => this.Trace = trace;

        public LapChannelTrace? Load(string traceId) => this.Trace;

        public void Delete(string traceId) => this.Trace = null;

        public IReadOnlyList<LapTraceInfo> List() => [];
    }

    /// <summary>The same figures for every context, remembering which one was asked about.</summary>
    private sealed class FixedFuelHistory(FuelHistoryFigures figures) : IFuelHistorySource
    {
        public FuelHistoryFigures Figures { get; } = figures;

        public PlanContext? AskedFor { get; private set; }

        public FuelHistoryFigures ForRace(PlanContext context)
        {
            this.AskedFor = context;
            return this.Figures;
        }

        public FuelHistoryFigures? Cached(PlanContext context) => this.Figures;
    }
}
