using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Live;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>
/// Looks up what Sprint's lap history holds for the track and car being driven — the fastest valid
/// lap and the usual fuel per lap (<see cref="FuelHistoryFigures"/>) — and hands it to the
/// telemetry engine (<see cref="TelemetryEngine.RequestStoredFigures"/>), for the dash's all-time
/// best and its fuel estimate. Reads the corpus only when the context changes: laps driven since
/// are seen by the engine itself (<see cref="LapPaceTracker"/>, <see cref="LapUsageTracker"/>), so
/// the stored figures need not follow them. Runs on the host's ingestion loop, never the telemetry
/// loop; not thread-safe.
/// </summary>
public sealed class StoredLapFiguresDelivery
{
    private readonly ILapHistoryStore _store;
    private readonly Action<StoredLapFigures?> _deliver;
    private (string Game, string Track, string Car)? _context;

    public StoredLapFiguresDelivery(ILapHistoryStore store, Action<StoredLapFigures?> deliver)
    {
        this._store = store ?? throw new ArgumentNullException(nameof(store));
        this._deliver = deliver ?? throw new ArgumentNullException(nameof(deliver));
    }

    /// <summary>Delivers the stored figures when <paramref name="frame"/> is in another context than the last one; otherwise does nothing.</summary>
    public void Observe(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);
        SessionInfo session = frame.Session;
        if (string.IsNullOrWhiteSpace(session.Game) || string.IsNullOrWhiteSpace(session.Track) || string.IsNullOrWhiteSpace(session.Car))
        {
            return; // not enough to name a context (the game still loading): keep what was delivered
        }

        (string Game, string Track, string Car) context = (session.Game, session.Track, CarNames.Of(session));
        if (context == this._context)
        {
            return;
        }

        this._context = context;
        IReadOnlyList<LapHistorySession> sessions = this._store.LoadAll();
        // The corpus rule: invalid laps and laps with no recorded time never count.
        List<double> times = sessions
            .Where(stored => stored.Context.Game == context.Game && stored.Context.TrackCourse == context.Track && stored.Context.CarModel == context.Car)
            .SelectMany(stored => stored.Laps)
            .Where(lap => lap.IsValid && lap.LapTimeSeconds > 0)
            .Select(lap => lap.LapTimeSeconds)
            .ToList();
        FuelHistoryFigures fuel = FuelHistoryFigures.From(sessions, new PlanContext(context.Game, context.Car, context.Track), onlyKind: null);
        double? best = times.Count > 0 ? times.Min() : null;
        this._deliver(best is null && fuel.FuelPerLapLiters is null
            ? null
            : new StoredLapFigures(context.Game, context.Track, context.Car, best, fuel.FuelPerLapLiters, fuel.FuelLaps));
    }
}
