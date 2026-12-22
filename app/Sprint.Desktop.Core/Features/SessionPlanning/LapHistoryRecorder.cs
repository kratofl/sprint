using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Features.Live;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>
/// The always-on lap recorder (#179). It watches live telemetry and appends every completed
/// lap to the lap-history corpus for <em>every</em> session type — practice included —
/// whether or not a plan is armed: a practice grind with no plan running is precisely the case
/// that used to produce nothing, and every lap not recorded is lost to every later feature. The
/// active plan only labels a lap (<see cref="LapHistoryRecord.PlanId"/>); it never decides
/// whether one is recorded.
/// <para>
/// Persistence is handed to <c>dispatch</c> rather than performed inline, so a slow or
/// locked disk cannot stall the telemetry read that delivered the frame.
/// </para>
/// </summary>
public sealed class LapHistoryRecorder
{
    private readonly ILapHistoryStore _store;

    // Nullable rather than defaulted to a no-op store. A no-op would still let this recorder
    // set a TraceId for a trace it then threw away, and the lap would advertise a tier nothing
    // can deliver — the exact lie the tier note exists to prevent.
    private readonly ILapTraceStore? _traces;

    private readonly Func<DateTimeOffset> _clock;
    private readonly Func<string> _idFactory;
    private readonly Action<Action> _dispatch;
    private readonly ILog _log;
    private readonly TrackMarkers? _markers;
    private readonly Func<string?> _activePlanId;

    // Strictly-forward guard for the trace, so it stays a function of position.
    private const double PositionEpsilon = 1e-6;

    // Below this a car in its stall counts as parked there (m/s).
    private const float StandingStill = 0.5f;

    // How far apart the two halves of a start/finish crossing can land. LMU's lap number comes
    // from the telemetry buffer and the lap time from scoring, which the game refreshes about
    // five times a second, so at the line either one can be a frame or two ahead of the other.
    private static readonly TimeSpan CrossingSkew = TimeSpan.FromSeconds(1);

    // The in-progress lap's observed samples. Held in memory and resampled once, at the
    // crossing, so a lap's shape costs one list append per frame and nothing on the disk path
    // mid-lap. Both stored tiers come out of this one buffer: the position→time reference
    // curve (#181) and the named-channel trace (#194).
    private readonly List<LapTraceSample> _samples = [];

    // The tail of the default hand-off's write chain. Only the telemetry thread extends it; the
    // host closes the recorder at shutdown only after that thread has stopped (FlushAsync).
    private Task _writes = Task.CompletedTask;

    private readonly SessionWatch _watch = new();
    private LapHistorySession? _session;
    private int _lastSeenLap;
    private bool _lastSeenLapIsValid = true;
    private int _sampledLap;
    private double? _fuelAtLastCrossing;
    private double? _energyAtLastCrossing;

    // The lap time the previous in-car frame reported, and when it last changed to a new one.
    // A change is the game saying "a lap was timed", which is what a crossing waits for.
    private double? _lastLapTimeSeen;
    private DateTimeOffset? _lapTimeChangedAt;

    // A crossing whose lap time has not arrived from scoring yet.
    private PendingLap? _pending;

    // The drive out of the garage in progress (LapHistoryRecord.Outing), and whether the car
    // has been back in the garage since it started.
    private int _outing = 1;
    private bool _garaged;

    // Whether the lap being driven has been in the pit lane or the garage (LapHistoryRecord.PitLane).
    private bool _pitThisLap;

    // The driver's markers on the lap being driven (metres from the line), and that lap's number.
    // They ride with the lap: into its pending crossing, then onto its notes once it is filed.
    private readonly List<double> _markersThisLap = [];
    private int _markedLap;

    public LapHistoryRecorder(
        ILapHistoryStore store,
        ILapTraceStore? traces = null,
        Func<DateTimeOffset>? clock = null,
        Func<string>? idFactory = null,
        Action<Action>? dispatch = null,
        ILog? log = null,
        TrackMarkers? markers = null,
        Func<string?>? activePlanId = null)
    {
        this._store = store ?? throw new ArgumentNullException(nameof(store));
        // Optional: a caller with nowhere to put traces still records laps and reference
        // curves, and those laps report the thinner tier honestly rather than not being
        // recorded at all.
        this._traces = traces;
        this._clock = clock ?? (() => DateTimeOffset.UtcNow);
        this._idFactory = idFactory ?? (() => Guid.NewGuid().ToString("N"));
        // The default hand-off runs the writes on the thread pool one after another, in the order
        // they were asked for: each session write carries its own copy of the session (Persist),
        // so an older copy landing after a newer one would drop the laps in between.
        this._dispatch = dispatch ?? this.InOrder;
        this._log = log ?? NullLog.Instance;
        // Optional: an import replays recorded laps nobody can press a button on.
        this._markers = markers;
        // The id of the plan armed or tracking right now (SessionPlannerService.ActivePlan), read at
        // each crossing; omitted, laps carry none (an import replays laps no plan was driving).
        this._activePlanId = activePlanId ?? (() => null);
    }

    /// <summary>The session currently being recorded into, or null when none is open.</summary>
    public LapHistorySession? OpenSession => this._session;

    /// <summary>
    /// Raised on the telemetry thread when the car drives out of the garage again — the moment
    /// after which its setup can no longer change. A handler must return quickly.
    /// </summary>
    public event Action? OutingStarted;

    /// <summary>
    /// Folds a live frame into the corpus. Opens a session the first time a usable context
    /// appears, appends a record on each lap crossing once the game has timed the lap, and
    /// starts a new session when the context or session kind changes or the game starts over.
    /// </summary>
    public void Ingest(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);
        // Taken on every frame, so a press with no lap to put it on is dropped, not kept for later.
        bool marked = this._markers?.Take() == true;
        // Before the context check: in the game's garage screen the frame may not name the car.
        this.ObserveGarage(frame);

        LapHistoryContext? context = ContextOf(frame.Session);
        if (context is null)
        {
            return;
        }

        HistorySessionKind kind = MapKind(frame.Session.SessionType);
        bool startedOver = this.StartedOver(frame);
        if (this._session is not null && (startedOver || !SameRun(this._session, context, kind)))
        {
            this.Close();
        }

        LapHistorySession session = this._session ??= this.OpenNew(context, kind);
        // Conditions can change while a session runs (a track dries, grip builds), and the
        // reading that matters is the one in force as laps are being filed.
        session.Conditions = MapConditions(frame.Conditions);
        // The tank comes from the car, not the session, so it is taken once the car reports one.
        if (frame.Car.FuelCapacityLiters is float tank && tank > 0)
        {
            session.Context.FuelCapacityLiters = tank;
        }

        if (this.CompletedLap(frame) is { } completed)
        {
            // The finished lap's samples are taken before this frame is sampled: at the line
            // the position has already wrapped and the lap timer has reseeded, so this frame's
            // sample belongs to the lap that is starting, not the one that just ended. A
            // crossing still waiting from the lap before never got a time, and is replaced.
            this._pending = new PendingLap(completed, [.. this._samples], frame.Timestamp, frame.Timestamp, frame.Lap.IsUnderReview, this.TakeMarkers(completed.LapNumber));
        }

        // After the crossing: this frame belongs to the lap that is starting.
        if (frame.Session.InCar && (frame.Car.InPitLane == true || frame.Car.InGarage == true))
        {
            this._pitThisLap = true;
        }

        this.ObserveLapTime(frame);
        this.SettlePendingLap(session, frame);
        this.Sample(frame);
        this.Mark(frame, session, marked);
    }

    /// <summary>Ends the open session, stamping when it finished. Safe to call repeatedly.</summary>
    public void Close()
    {
        if (this._session is null)
        {
            return;
        }

        LapHistorySession finished = this._session;
        finished.EndedAt = this._clock();
        this._session = null;
        this._lastSeenLap = 0;
        this._lastSeenLapIsValid = true;
        this._pitThisLap = false;
        this._sampledLap = 0;
        this._samples.Clear();
        // Measured against the next session's own first crossing, never this one's: a new
        // session can start on less fuel than this one ended on, which would read as usage.
        this._fuelAtLastCrossing = null;
        this._energyAtLastCrossing = null;
        this._lastLapTimeSeen = null;
        this._lapTimeChangedAt = null;
        // A crossing the game never timed has nothing to file.
        this._pending = null;
        this._outing = 1;
        this._garaged = false;
        // A lap that was never finished is never filed, and its markers go with it.
        this._markersThisLap.Clear();
        this._markedLap = 0;

        // A session with no completed laps carries nothing a reader could use.
        if (finished.Laps.Count > 0)
        {
            this.Persist(finished);
        }
    }

    /// <summary>
    /// Waits, for at most <paramref name="timeout"/>, for every write handed off so far to land;
    /// true when they did. The host calls it on shutdown, once the telemetry thread has stopped and
    /// <see cref="Close"/> has queued the finished session behind the last lap's writes, so the
    /// process does not exit with the session still looking live. A custom <c>dispatch</c> owns its
    /// own writes, so with one this returns true at once.
    /// </summary>
    public async Task<bool> FlushAsync(TimeSpan timeout)
    {
        try
        {
            await this._writes.WaitAsync(timeout);
            return true;
        }
        catch (TimeoutException)
        {
            return false;
        }
    }

    /// <summary>
    /// The bucket this frame belongs to, or null when the game has not told us enough to
    /// file a lap. Guessing here would be worse than not recording: a lap filed under the
    /// wrong context silently corrupts every statistic drawn from it.
    /// </summary>
    private static LapHistoryContext? ContextOf(SessionInfo session)
    {
        if (string.IsNullOrWhiteSpace(session.Game)
            || string.IsNullOrWhiteSpace(session.Track)
            || string.IsNullOrWhiteSpace(session.Car))
        {
            return null;
        }

        string? carType = string.IsNullOrWhiteSpace(session.CarType) ? null : session.CarType;
        return new LapHistoryContext
        {
            Game = session.Game,
            TrackCourse = session.Track,
            CarModel = CarNames.Of(session),
            TrackLengthMeters = session.TrackLengthMeters,
            CarClass = string.IsNullOrWhiteSpace(session.CarClass) ? null : session.CarClass,
            CarType = carType,
            // The game's car name is an entry (a livery) only when the game names the model apart from it.
            Livery = carType is not null && session.Car != carType ? session.Car : null,
        };
    }

    /// <summary>
    /// Maps the live contract's session type onto the corpus's own on-disk kind. The two are
    /// intentionally separate types; this is the single place they meet.
    /// </summary>
    private static HistorySessionKind MapKind(SessionType sessionType) => sessionType switch
    {
        SessionType.Practice => HistorySessionKind.Practice,
        SessionType.Qualify => HistorySessionKind.Qualifying,
        SessionType.Race => HistorySessionKind.Race,
        SessionType.Warmup => HistorySessionKind.Warmup,
        _ => HistorySessionKind.Unknown,
    };

    /// <summary>
    /// Copies the live conditions onto the corpus's own shape. Nothing is defaulted: a value
    /// the game never reported stays null so a later filter can tell "dry" from "unknown".
    /// </summary>
    private static LapHistoryConditions MapConditions(SessionConditions conditions) => new()
    {
        PathWetness = conditions.PathWetness,
        TrackGripLevel = conditions.TrackGripLevel,
        FuelMultiplier = conditions.FuelMultiplier,
        TireMultiplier = conditions.TireMultiplier,
        FixedSetup = conditions.FixedSetup,
    };

    private static bool SameRun(LapHistorySession session, LapHistoryContext context, HistorySessionKind kind) =>
        session.Kind == kind
        && session.Context.Game == context.Game
        && session.Context.TrackCourse == context.TrackCourse
        && session.Context.CarModel == context.CarModel;

    /// <summary>
    /// Whether the game began another session of the same kind, car and track: its clock ran back,
    /// or its lap count did (a server joined mid-session can have the later clock). Filed on into
    /// the open session, its laps would repeat numbers that session already has. Out of the car the
    /// game reports no lap, so only a count seen in the car says anything.
    /// </summary>
    private bool StartedOver(TelemetryFrame frame) =>
        this._watch.StartedOver(frame.Session)
        || (frame.Session.InCar && frame.Lap.CurrentLap < this._lastSeenLap);

    private LapHistorySession OpenNew(LapHistoryContext context, HistorySessionKind kind) => new()
    {
        Id = this._idFactory(),
        Context = context,
        Kind = kind,
        Origin = LapHistoryOrigin.Recorded,
        StartedAt = this._clock(),
    };

    /// <summary>
    /// The lap that just finished, or null when this frame is not a crossing. A crossing is a
    /// lap-number increment, so a phantom lap 0 is never recorded. The record has no time or
    /// sectors yet: those come from scoring, which can lag the lap number at the line, and
    /// <see cref="SettlePendingLap"/> fills them in once the game has timed the lap.
    /// </summary>
    private LapHistoryRecord? CompletedLap(TelemetryFrame frame)
    {
        int currentLap = frame.Lap.CurrentLap;
        if (this._lastSeenLap == 0)
        {
            this._lastSeenLap = currentLap;
            this._lastSeenLapIsValid = frame.Lap.IsValid;
            return null;
        }

        if (currentLap <= this._lastSeenLap)
        {
            this._lastSeenLap = Math.Max(this._lastSeenLap, currentLap);
            this._lastSeenLapIsValid = frame.Lap.IsValid;
            return null;
        }

        int finished = this._lastSeenLap;
        bool finishedIsValid = this._lastSeenLapIsValid;
        this._lastSeenLap = currentLap;
        this._lastSeenLapIsValid = frame.Lap.IsValid;

        double? fuel = Reported(frame.Car.FuelLiters);
        double? energy = Reported(frame.Energy.VirtualEnergy);
        LapHistoryRecord record = new()
        {
            LapNumber = finished,
            Outing = this._outing,
            PlanId = this._activePlanId(),
            CompletedAt = frame.Timestamp,
            // The crossing frame already describes the new lap. LMU may not mark that lap
            // countable yet, so the completed lap keeps the last validity observed before
            // the lap number changed.
            IsValid = finishedIsValid,
            PitLane = this._pitThisLap,
            FuelRemainingLiters = fuel,
            FuelUsedLiters = Consumed(this._fuelAtLastCrossing, fuel),
            VirtualEnergyRemaining = energy,
            VirtualEnergyUsed = Consumed(this._energyAtLastCrossing, energy),
            // A frame always carries four corners; out of the car they are all zero. Filing
            // four all-null corners for every lap would be noise on disk, so only corners
            // that actually report anything are kept.
            Tires = [.. frame.Tires.Where(Reporting).Select(MapTire)],
        };

        this._fuelAtLastCrossing = fuel;
        this._energyAtLastCrossing = energy;
        this._pitThisLap = false;
        return record;
    }

    /// <summary>
    /// Counts drives out of the garage. The car is in the garage while the driver is out of it
    /// (the game's garage screen, where setups are changed) or while it stands still in its
    /// stall; a car merely rolling through the pit lane past its stall is not. The first frame
    /// back on the move starts the next outing.
    /// </summary>
    private void ObserveGarage(TelemetryFrame frame)
    {
        bool garaged = !frame.Session.InCar
            || (frame.Car.InGarage == true && frame.Car.SpeedMetersPerSecond < StandingStill);
        if (garaged)
        {
            this._garaged = true;
            return;
        }

        if (!this._garaged)
        {
            return;
        }

        this._garaged = false;
        // Before the first lap there is no earlier outing to tell this one apart from.
        if (this._session?.Laps.Count > 0 || this._pending is not null)
        {
            this._outing++;
        }

        this.OutingStarted?.Invoke();
    }

    /// <summary>
    /// Notes when the game reports a new lap time. Only in-car frames count: out of the car
    /// the frame carries no lap time at all, and getting back in would read as a new one.
    /// </summary>
    private void ObserveLapTime(TelemetryFrame frame)
    {
        if (!frame.Session.InCar)
        {
            return;
        }

        double lapTime = frame.Lap.LastLapTime;
        if (this._lastLapTimeSeen is { } seen && lapTime > 0 && lapTime != seen)
        {
            this._lapTimeChangedAt = frame.Timestamp;
        }

        this._lastLapTimeSeen = lapTime;
    }

    /// <summary>
    /// Files the waiting crossing once its lap time has arrived: a new time reported within
    /// <see cref="CrossingSkew"/> of the line, before or after it. The frame on the crossing
    /// itself can still carry the lap before's time, and filing that would give every lap its
    /// predecessor's time. A crossing that gets no new time in that window was not timed (an
    /// out lap, say) and is dropped rather than filed under a guess. A lap that crossed the line
    /// under review waits for the verdict, takes its validity from it (LapState.LastLapValid) and
    /// gets the same window from then on.
    /// </summary>
    private void SettlePendingLap(LapHistorySession session, TelemetryFrame frame)
    {
        if (this._pending is not { } pending)
        {
            return;
        }

        if (pending.UnderReview)
        {
            if (frame.Lap.IsUnderReview)
            {
                return;
            }

            pending.Record.IsValid = frame.Lap.LastLapValid;
            pending = pending with { UnderReview = false, WaitsFrom = frame.Timestamp };
            this._pending = pending;
        }

        bool timed = this._lapTimeChangedAt is { } changedAt
            && changedAt >= pending.CrossedAt - CrossingSkew
            && frame.Lap.LastLapTime > 0;
        if (timed)
        {
            this._pending = null;
            this._lapTimeChangedAt = null;
            this.FileLap(session, pending, frame.Lap);
        }
        else if (frame.Timestamp - pending.WaitsFrom > CrossingSkew)
        {
            this._pending = null;
        }
    }

    /// <summary>Completes a crossing with the time and sectors scoring reported for it, and files it.</summary>
    private void FileLap(LapHistorySession session, PendingLap pending, LapState lap)
    {
        LapHistoryRecord record = pending.Record;
        record.LapTimeSeconds = lap.LastLapTime;
        record.SectorsSeconds = [.. lap.LastLapSectorsSeconds];
        record.ReferenceCurve = LapReferenceCurve.FromSamples(
            [.. pending.Samples.Select(sample => (sample.Position, sample.ElapsedSeconds))],
            record.LapTimeSeconds);

        LapChannelTrace? trace = null;
        if (this._traces is not null)
        {
            trace = LapChannelTrace.FromSamples(pending.Samples, record.LapTimeSeconds, session.Context.TrackLengthMeters);
            if (trace is not null)
            {
                record.TraceId = LapTraceId.For(session.Id, record.LapNumber);
            }
        }

        session.Laps.Add(record);
        if (trace is not null && record.TraceId is { } traceId)
        {
            this.PersistTrace(traceId, trace);
        }

        this.Persist(session);
        if (pending.Markers.Length > 0)
        {
            this.PersistMarkers(session.Id, record.LapNumber, pending.Markers);
        }
    }

    /// <summary>
    /// Places a marker for the driver's "Mark this spot" press on the lap being driven, at the car's
    /// distance from the line (<see cref="TrackMarkers"/>); one per frame, however many presses it
    /// saw. A press out of the car, in the garage or the pit lane, or before a lap is running is
    /// ignored: there is no driven lap there to review.
    /// </summary>
    private void Mark(TelemetryFrame frame, LapHistorySession session, bool marked)
    {
        if (!marked
            || !frame.Session.InCar
            || frame.Car.InGarage == true
            || frame.Car.InPitLane == true
            || frame.Lap.CurrentLap < 1
            || !float.IsFinite(frame.Lap.TrackPosition))
        {
            return;
        }

        if (frame.Lap.CurrentLap != this._markedLap)
        {
            this._markersThisLap.Clear();
            this._markedLap = frame.Lap.CurrentLap;
        }

        // Laid out on the length Analysis draws the lap on, so the note lands where it was pressed.
        double length = session.Context.TrackLengthMeters ?? LapChannelTrace.FallbackTrackLengthMeters;
        double position = Math.Clamp((double)frame.Lap.TrackPosition, 0, 1);
        // Just after the line the lap number can tick over before the position wraps (Sample):
        // a press there is at the start of the new lap, not at the end of it.
        if (this._samples.Count == 0 && position > LapCompleteness.StartMax && frame.Lap.CurrentLapTime <= CrossingSkew.TotalSeconds)
        {
            position = 0;
        }

        this._markersThisLap.Add(position * length);
    }

    /// <summary>The markers on <paramref name="lapNumber"/>, which just finished; any left from another lap are dropped.</summary>
    private double[] TakeMarkers(int lapNumber)
    {
        double[] markers = this._markedLap == lapNumber ? [.. this._markersThisLap] : [];
        this._markersThisLap.Clear();
        return markers;
    }

    /// <summary>
    /// Accumulates the in-progress lap's position→time trace, which the crossing resamples
    /// into the lap's reference curve.
    /// </summary>
    private void Sample(TelemetryFrame frame)
    {
        // Out of the car the driver is in the monitor or the box. Splicing the stints either
        // side of that onto one trace would describe a lap nobody drove, so the trace starts
        // over and the completeness guard decides whether what is left still spans the lap.
        if (!frame.Session.InCar)
        {
            this._samples.Clear();
            return;
        }

        // Any lap change starts a new trace, including one whose predecessor was never filed
        // (no completed time): the position wrap would otherwise leave the whole next lap
        // behind the previous trace's high-water mark and silently unsampled.
        if (frame.Lap.CurrentLap != this._sampledLap)
        {
            this._samples.Clear();
            this._sampledLap = frame.Lap.CurrentLap;
        }

        // A non-finite reading compares false against everything, so keeping it would make
        // every real sample after it look like backwards progress. Unlike the live delta, this
        // trace is written down, and nothing reading it back could tell it was never real.
        if (!float.IsFinite(frame.Lap.TrackPosition))
        {
            return;
        }

        // A trace never starts past the point a lap could still pass the completeness guard.
        // That also covers the line skew: the lap number (telemetry) usually ticks over a few
        // frames before the position (scoring) wraps, and a trace seeded with the old lap's
        // ~0.99 would reject every position of the new lap as backwards.
        double position = Math.Clamp((double)frame.Lap.TrackPosition, 0, 1);
        if (this._samples.Count == 0 && position > LapCompleteness.StartMax)
        {
            return;
        }

        if (this._samples.Count == 0 || position > this._samples[^1].Position + PositionEpsilon)
        {
            this._samples.Add(new LapTraceSample(
                position,
                // Stored in km/h: the unit the driver reads and the unit the HUD draws.
                frame.Car.SpeedMetersPerSecond * 3.6f,
                frame.Car.Throttle,
                frame.Car.Brake,
                frame.Car.Steering,
                frame.Car.Gear,
                Math.Max(frame.Lap.CurrentLapTime, 0),
                frame.Car.Pose is { } pose
                    ? new LapTraceWorld((float)pose.PositionX, (float)pose.PositionY, (float)pose.PositionZ)
                    : null,
                frame.Car.ThrottleApplied,
                frame.Car.BrakeApplied,
                LapTraceSettings.From(frame.Electronics, frame.Car.BrakeBiasRear),
                LapTraceCar.Read(frame)));
        }
    }

    /// <summary>A channel the game did not fill reads as zero; that is unknown, not empty.</summary>
    private static double? Reported(float value) =>
        float.IsFinite(value) && value > 0 ? value : null;

    /// <summary>
    /// What the lap consumed, measured between two crossings. Null when there is no earlier
    /// crossing to measure against, and null when the level went <em>up</em> — a pit stop
    /// refilled the tank, so this lap's usage simply was not observed. A negative number
    /// here would poison every average drawn from the corpus.
    /// </summary>
    private static double? Consumed(double? before, double? after) =>
        before is { } start && after is { } end && start >= end ? start - end : null;

    private static LapHistoryTire MapTire(TireState tire) => new()
    {
        Position = tire.Position.ToString(),
        // Wear is a fraction of maximum, so 0 legitimately means "new" and must not be read
        // as unknown — the corner only gets filed when it is reporting at all.
        WearPercent = tire.WearPercent,
        Compound = string.IsNullOrWhiteSpace(tire.Compound) ? null : tire.Compound,
        TempAverageCelsius = Reported(tire.TempSurfaceCelsius),
        PressureKPa = Reported(tire.PressureKPa),
    };

    private static bool Reporting(TireState tire) =>
        tire.PressureKPa > 0
        || tire.TempSurfaceCelsius > 0
        || !string.IsNullOrWhiteSpace(tire.Compound);

    /// <summary>
    /// Files the lap's channel trace. Dispatched like the session write: a trace is the largest
    /// thing Sprint stores, so it is the last thing that should meet the telemetry thread.
    /// </summary>
    private void PersistTrace(string traceId, LapChannelTrace trace) => this._dispatch(() =>
    {
        try
        {
            this._traces?.Save(traceId, trace);
        }
        catch (Exception ex)
        {
            // A lost trace costs the lap its richest tier, never the lap itself.
            this._log.Warn($"Failed to persist lap trace '{traceId}'", ex);
        }
    });

    /// <summary>Files a lap's markers as the driver's notes, off the telemetry thread like the lap itself.</summary>
    private void PersistMarkers(string sessionId, int lapNumber, double[] markers) => this._dispatch(() =>
    {
        try
        {
            this._markers?.File(sessionId, lapNumber, markers);
        }
        catch (Exception ex)
        {
            // A lost marker costs the driver a note, never the lap.
            this._log.Warn($"Failed to file the markers on lap {lapNumber} of '{sessionId}'", ex);
        }
    });

    private void Persist(LapHistorySession session)
    {
        // Copied here, on the telemetry thread: the write runs later on the dispatch hand-off, and
        // serialising the live session there would race the next lap's Laps.Add and the per-frame
        // context and conditions updates.
        LapHistorySession snapshot = session.Snapshot();
        this._dispatch(() =>
        {
            try
            {
                this._store.Save(snapshot);
            }
            catch (Exception ex)
            {
                // Losing a lap must never take the telemetry pipeline with it.
                this._log.Warn($"Failed to persist lap-history session '{snapshot.Id}'", ex);
            }
        });
    }

    // Each write starts once the one before it has finished. The work catches its own failures, so
    // a failed write never stops the ones after it.
    private void InOrder(Action work) =>
        this._writes = this._writes.ContinueWith(_ => work(), CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);

    /// <summary>
    /// A finished lap waiting for its time from <c>WaitsFrom</c> (the line, or the verdict of a review
    /// open at it) and, while <c>UnderReview</c>, for that verdict; with the samples it was driven
    /// through and the driver's markers on it.
    /// </summary>
    private sealed record PendingLap(LapHistoryRecord Record, LapTraceSample[] Samples, DateTimeOffset CrossedAt, DateTimeOffset WaitsFrom, bool UnderReview, double[] Markers);
}
