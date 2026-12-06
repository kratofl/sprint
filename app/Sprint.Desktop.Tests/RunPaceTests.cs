using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// Comparing runs: which laps say something about the car, the figures over them, the recorder
/// marking laps through the pit lane, and the runs Analysis offers to put side by side.
/// </summary>
public sealed class RunPaceTests : IDisposable
{
    private static readonly DateTimeOffset Start = new(2026, 12, 6, 18, 0, 0, TimeSpan.Zero);

    private readonly string _root = Path.Combine(Path.GetTempPath(), "sprint-run-pace-" + Guid.NewGuid().ToString("N"));

    public RunPaceTests() => Directory.CreateDirectory(this._root);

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

    [Fact]
    public void Out_laps_in_laps_and_spins_do_not_count()
    {
        RunPace pace = RunPace.Of(
            [
                Lap(1, 140.0, pitLane: true),
                Lap(2, 126.0, fuel: 3.3),
                Lap(3, 126.2, fuel: 3.2),
                // A spin: more than 7 % off the fastest.
                Lap(4, 136.0),
                Lap(5, 126.4, fuel: 3.1),
                Lap(6, 135.0, pitLane: true),
            ],
            knowsRuns: true);

        Assert.Equal([2, 3, 5], pace.CountedLaps);
        Assert.Equal(126.2, pace.PaceSeconds);
        Assert.Equal(0.163, pace.SpreadSeconds ?? 0, precision: 3);
        // 126.0 → 126.4 over laps 2 → 5: losing 0.13 s a lap.
        Assert.Equal(0.129, pace.DropOffSecondsPerLap ?? 0, precision: 3);
        Assert.Equal(3.2, pace.FuelPerLapLiters ?? 0, precision: 6);
    }

    [Fact]
    public void Without_pit_lane_records_a_run_s_first_lap_is_its_out_lap()
    {
        CorpusLap[] laps = [Lap(1, 126.5, pitLane: null), Lap(2, 126.0, pitLane: null), Lap(3, 126.3, pitLane: null)];

        Assert.Equal([2, 3], RunPace.Of(laps, knowsRuns: true).CountedLaps);
        // A session that does not know its runs did not necessarily start in the garage.
        Assert.Equal([1, 2, 3], RunPace.Of(laps, knowsRuns: false).CountedLaps);
        // Two laps: a pace and a spread, but no drop-off to speak of.
        Assert.Null(RunPace.Of(laps, knowsRuns: true).DropOffSecondsPerLap);
    }

    [Fact]
    public void The_recorder_marks_laps_that_went_through_the_pit_lane()
    {
        LocalLapHistoryStore store = new(Path.Combine(this._root, "lap-history"));
        LapHistoryRecorder recorder = new(store, clock: () => Start, idFactory: () => "hs-1", dispatch: work => work());

        // Out of the pit lane onto lap 1, a flying lap 2, then into the pit lane on lap 3.
        recorder.Ingest(Frame(1, 0, 0, pitLane: true));
        recorder.Ingest(Frame(1, 0, 20));
        recorder.Ingest(Frame(2, 140.0, 140));
        recorder.Ingest(Frame(3, 126.0, 266));
        recorder.Ingest(Frame(3, 126.0, 380, pitLane: true));
        recorder.Ingest(Frame(4, 133.0, 399, pitLane: true));

        LapHistorySession session = Assert.Single(store.LoadAll());
        Assert.Equal([(1, true), (2, false), (3, true)], session.Laps.Select(lap => (lap.LapNumber, lap.PitLane ?? false)));
    }

    [Fact]
    public void Compare_offers_the_runs_of_every_own_session_with_this_car_here()
    {
        LocalLapHistoryStore history = new(Path.Combine(this._root, "lap-history"));
        history.Save(Session("today", Start, [Record(1, 1, 126.0), Record(2, 1, 126.2), Record(3, 2, 125.8)]));
        history.Save(Session("tuesday", Start.AddDays(-4), [Record(1, 1, 127.0), Record(2, 1, 126.8)]));
        history.Save(Session("ada", Start.AddDays(-1), [Record(1, 1, 124.9)], sharedFrom: "Ada"));
        AnalysisController analysis = new(new LapCorpusBrowser(history, new LocalLapTraceStore(Path.Combine(this._root, "lap-traces"))));
        analysis.SelectSession(analysis.Filter.Sessions.Single(session => session.Id == "today"));

        AnalysisState state = analysis.State();

        Assert.Equal([("today", 1), ("today", 2), ("tuesday", 1)], state.CourseRuns.Select(run => (run.SessionId, run.Number)));
        Assert.Equal(state.Runs.Select(run => run.Pace.PaceSeconds), state.CourseRuns.Take(2).Select(run => run.Pace.PaceSeconds));
        Assert.Equal(126.9, state.CourseRuns[2].Pace.PaceSeconds ?? 0, precision: 6);
    }

    private static CorpusLap Lap(int number, double seconds, bool? pitLane = false, double? fuel = null) =>
        new("s", number, $"Lap {number}", "", seconds, LapTargetTier.TimeOnly, new LapHistoryContext(), Start, null, Outing: 1, FuelUsedLiters: fuel, PitLane: pitLane);

    private static LapHistoryRecord Record(int number, int outing, double seconds) => new()
    {
        LapNumber = number,
        Outing = outing,
        LapTimeSeconds = seconds,
        PitLane = false,
        CompletedAt = Start.AddSeconds(number * 130),
    };

    private static LapHistorySession Session(string id, DateTimeOffset startedAt, List<LapHistoryRecord> laps, string? sharedFrom = null) => new()
    {
        Id = id,
        Kind = HistorySessionKind.Practice,
        StartedAt = startedAt,
        SharedFrom = sharedFrom,
        Context = new LapHistoryContext { Game = "Le Mans Ultimate", TrackCourse = "Spa-Francorchamps", CarModel = "Porsche 963" },
        Laps = laps,
    };

    private static TelemetryFrame Frame(int lap, double lastLapTime, double seconds, bool pitLane = false) => new()
    {
        Timestamp = Start.AddSeconds(seconds),
        Session = new SessionInfo
        {
            Game = "Le Mans Ultimate",
            Track = "Spa-Francorchamps",
            Car = "Porsche 963",
            SessionType = SessionType.Practice,
            InCar = true,
        },
        Car = new CarState { SpeedMetersPerSecond = 30f, InPitLane = pitLane },
        Lap = new LapState { CurrentLap = lap, LastLapTime = lastLapTime },
    };
}
