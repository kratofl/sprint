using Sprint.Desktop.Api.Telemetry;

namespace Sprint.Desktop.Features.Live;

/// <summary>
/// A reference lap handed to <see cref="DeltaTracker"/> from outside the session — a lap
/// the driver chose to be measured against rather than one this session produced. Stated
/// as a uniform position→time curve (time at index <c>i</c> is the elapsed lap time at
/// track position <c>i * PositionStep</c>), which is the shape the lap-history corpus
/// stores.
/// </summary>
/// <remarks>
/// Deliberately a plain telemetry-side value: the tracker never learns what a plan or a
/// history record is, so the planner can be replaced without touching the delta path.
/// </remarks>
public sealed record DeltaReference
{
    /// <summary>Sampling interval as a fraction of a lap. Must be greater than zero.</summary>
    public required double PositionStep { get; init; }

    /// <summary>Elapsed lap time at each sampled position, from the line onwards.</summary>
    public required IReadOnlyList<double> TimesSeconds { get; init; }

    /// <summary>The reference lap's own total time, reported as <see cref="LapState.TargetLapTime"/>.</summary>
    public required double LapTimeSeconds { get; init; }

    /// <summary>
    /// Only until this session has a valid lap of its own: then the session's fastest takes over.
    /// For the fallback to your fastest lap ever, never for a lap the driver chose as a target.
    /// </summary>
    public bool UntilSessionBest { get; init; }
}

/// <summary>
/// Pure lap-delta computation: builds a position→time reference curve from the
/// fastest completed valid lap and injects <see cref="LapState.Delta"/> (the
/// position-relative gap to that reference; negative = ahead) and
/// <see cref="LapState.TargetLapTime"/> (the reference lap's total time) into a
/// frame via a <em>non-mutating</em> record <c>with</c>-copy. This is the
/// .NET analogue of the old Go <c>internal/delta</c> tracker (reference store +
/// position tracker + manual reference) that fed delta augmentation.
/// </summary>
/// <remarks>
/// <para><b>Threading.</b> Single-threaded and reader-thread-owned: every method
/// MUST be called on the telemetry engine's reader thread, so there is no internal
/// locking (matching the old single-goroutine tracker). When WS8 wires
/// <c>dash.target.set</c> to <see cref="SetManualReference"/>, that command must be
/// marshalled onto the reader thread by the engine, never invoked cross-thread.</para>
///
/// <para><b>Lap boundary.</b> The authoritative boundary is a <em>lap-number
/// increment</em> (an integer, jitter-free). In LMU it comes from telemetry while the
/// track position comes from scoring (~5 Hz), so the two disagree for a frame or two at
/// the line, usually with the lap number first. We deliberately do not also key off the
/// float track-position wrap, which would risk a double-finalize across that window;
/// instead a new lap's trace waits for the position to reach the start of the lap.</para>
///
/// <para><b>Reference total.</b> On the boundary frame the adapter has already
/// reseeded <see cref="LapState.CurrentLapTime"/> to the <em>new</em> lap's small
/// starting value, so the completed lap's total is taken from
/// <see cref="LapState.LastLapTime"/>, which comes with the slower scoring block: the lap
/// waits up to a second for the game's new time, and a lap the game gave none, such as an
/// out lap, is never adopted. The in-progress trace is finished <em>before</em> the
/// boundary frame's sample is appended.</para>
/// </remarks>
public sealed class DeltaTracker
{
    // A completed lap is only adopted as a reference if its trace spans roughly the
    // whole lap, so a partial join-mid-session lap or a pit out-lap is rejected.
    private const double CompleteStartMax = 0.2; // first sample must be at/under this position
    private const double CompleteEndMin = 0.8;   // last sample must be at/over this position
    private const int CompleteMinSamples = 8;
    private const double PosEpsilon = 1e-6;       // strictly-ascending guard for interpolation
    private const double WrapJumpThreshold = 0.5; // a backward position jump beyond this = a start/finish crossing, not jitter

    // How far apart the line and the lap's time may arrive, as LapHistoryRecorder allows: the lap
    // number comes with telemetry, the lap time with the slower scoring block.
    private static readonly TimeSpan CrossingSkew = TimeSpan.FromSeconds(1);

    private readonly List<(double Pos, double Time)> _current = new();

    private (double Pos, double Time)[]? _reference;
    private double _referenceTotal;
    private bool _manualReference;

    // An externally chosen reference lap (a plan target, #189). Held apart from the
    // auto-adopted session best rather than overwriting it, so clearing it restores the
    // session-best comparison that was being tracked underneath all along.
    private (double Pos, double Time)[]? _planReference;
    private double _planReferenceTotal;
    private bool _planUntilSessionBest;

    // In-progress lap accumulation.
    private bool _haveLap;
    private int _lapNumber;
    private double _prevPos;     // previous frame's track position (line-crossing detection)
    private double _lastDelta;   // last computed delta, held through a region desync at the line
    private bool _outLap;        // the lap began in the pit lane or the garage (LapState.IsOutLap)

    // A lap finished at the line that counted, waiting for the game's time for it.
    private PendingLap? _pending;
    private double? _lapTimeSeen;           // LastLapTime on the previous in-car frame
    private DateTimeOffset? _lapTimeChangedAt; // when the game last reported a new lap time

    // Continuity tracking for hard resets (session/track change, teleport).
    private string _track = "";
    private SessionType _session = SessionType.Unknown;
    private bool _inCar;

    /// <summary>
    /// Return <paramref name="frame"/> with <see cref="LapState.IsOutLap"/> while in the car, and
    /// with computed <see cref="LapState.Delta"/> and <see cref="LapState.TargetLapTime"/> when a
    /// reference lap exists (the delta 0 on an out lap, which has no time to compare); out of the
    /// car it is returned unchanged. Never mutates the input.
    /// </summary>
    public TelemetryFrame Augment(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);

        LapState lap = frame.Lap;

        // Off-track: end the current stint's trace (so a re-entry doesn't splice onto
        // it) but keep the reference — it is still a valid target for this session.
        if (!frame.Session.InCar)
        {
            if (this._inCar)
            {
                this.EndStint();
            }

            this._inCar = false;
            return frame;
        }

        // Hard reset on a genuine discontinuity. A new venue/session discards a stale
        // reference even when the car left the cockpit in between (so it is NOT gated on
        // an in-progress lap — pitting clears _haveLap but the reference must still go).
        // The venue check only fires once we actually hold state, so the very first
        // in-car frame (when _track is still "") doesn't churn. A lap number going
        // backwards is a session restart / teleport.
        bool venueChanged = (frame.Session.Track != this._track || frame.Session.SessionType != this._session)
                           && (this._haveLap || this._reference is not null);
        bool lapWentBack = this._haveLap && lap.CurrentLap < this._lapNumber;
        if (venueChanged || lapWentBack)
        {
            this.ResetAll();
        }

        if (!this._inCar)
        {
            // Fresh stint: start a clean trace, keep any session reference.
            this.EndStint();
        }

        this._inCar = true;
        this._track = frame.Session.Track;
        this._session = frame.Session.SessionType;
        this.ObserveLapTime(frame);

        double pos = Math.Clamp(lap.TrackPosition, 0.0, 1.0);

        // The integer lap number (telemetry region) and the float track position
        // (scoring region) can disagree by a frame about whether the start/finish line
        // was just crossed. When exactly one of them says "new lap", the lap-relative
        // time and position are momentarily inconsistent and a naive delta would spike by
        // ~a whole lap. Detect that desync and hold the last delta until they agree.
        bool lapAdvanced = this._haveLap && lap.CurrentLap > this._lapNumber;
        bool posWrapped = this._haveLap && pos + WrapJumpThreshold < this._prevPos;
        bool lineSkew = this._haveLap && lapAdvanced != posWrapped;

        // A lap that begins in the pits (leaving the garage, or crossing the line in the pit
        // lane) is an out lap: its time includes the pit lane, so its delta would mean nothing.
        bool inPits = frame.Car.InPitLane == true || frame.Car.InGarage == true;
        if (!this._haveLap)
        {
            this.BeginLap(lap.CurrentLap, inPits);
        }
        else if (lapAdvanced)
        {
            // Lap boundary: finish the just-completed lap BEFORE recording the new
            // lap's first sample (CurrentLapTime is already reseeded on this frame).
            this._pending = this.FinishedLap(lap.LastLapValid, lap.IsUnderReview, frame.Timestamp);
            this.BeginLap(lap.CurrentLap, inPits);
        }

        this.SettlePendingLap(frame);

        // Accumulate the in-progress lap. Append only on strictly-forward progress so
        // the reference stays a function of position (no duplicate/again-backwards pos).
        // A trace never starts past CompleteStartMax: such a lap could not be adopted
        // anyway, and it keeps the old lap's ~0.99 position — still showing after the lap
        // number has ticked over — from seeding a trace that rejects the whole new lap.

        bool startsTrace = this._current.Count == 0 && pos <= CompleteStartMax;
        if (startsTrace || (this._current.Count > 0 && pos > this._current[^1].Pos + PosEpsilon))
        {
            this._current.Add((pos, NonNegative(lap.CurrentLapTime)));
        }

        this._prevPos = pos;

        // A chosen plan target outranks the session best: it is what the driver said they
        // are driving against. Your fastest lap ever only stands in until the session has its own.
        bool planWins = this._planReference is not null && !(this._planUntilSessionBest && this._reference is not null);
        (double Pos, double Time)[]? reference = planWins ? this._planReference : this._reference;
        if (reference is null)
        {
            return frame with { Lap = lap with { IsOutLap = this._outLap } }; // nothing to compare against yet
        }

        double referenceTotal = planWins ? this._planReferenceTotal : this._referenceTotal;

        // Hold the last delta through the 1–2 frame line desync rather than emitting a
        // ~full-lap spike; otherwise compute the position-relative gap. An out lap has none,
        // and leaves none to hold into the first timed lap.
        if (this._outLap)
        {
            this._lastDelta = 0;
        }
        else if (!lineSkew)
        {
            this._lastDelta = Sanitize(NonNegative(lap.CurrentLapTime) - ReferenceTimeAt(reference, referenceTotal, pos));
        }

        return frame with
        {
            Lap = lap with { Delta = this._lastDelta, TargetLapTime = referenceTotal, IsOutLap = this._outLap }
        };
    }

    /// <summary>Forget all state (reference + in-progress lap). For a full restart.</summary>
    public void Reset() => this.ResetAll();

    /// <summary>
    /// Pin the current reference lap as a manual target and stop auto-replacing it with
    /// faster laps. Reader-thread-only effect requested through
    /// <see cref="TelemetryEngine.RequestManualReference"/>.
    /// No-op until a reference has actually been adopted — pinning "nothing" would
    /// otherwise permanently disable auto-adoption.
    /// </summary>
    public void SetManualReference()
    {
        if (this._reference is not null)
        {
            this._manualReference = true;
        }
    }

    /// <summary>Resume automatic best-lap reference adoption.</summary>
    public void ClearManualReference() => this._manualReference = false;

    /// <summary>
    /// Measure against <paramref name="reference"/> — a lap chosen outside this session —
    /// instead of the session best, or pass <c>null</c> to go back to the session best.
    /// <para>
    /// Applied the moment it is called: the caller owns <em>when</em> a target changes
    /// (targets latch at the start/finish line, #189), because only the caller knows that a
    /// target changed at all. A curve that cannot describe a lap — no step, fewer than two
    /// samples, no total — clears instead of being half-adopted, so a truncated stored curve
    /// degrades to the session best rather than to a delta against nothing.
    /// </para>
    /// <para>
    /// Auto-adoption keeps running underneath, so the session best is still there when the
    /// target is cleared. Reader-thread-only, like every other method here; the engine
    /// marshals the request (see <see cref="TelemetryEngine.RequestPlanReference"/>).
    /// </para>
    /// </summary>
    public void SetPlanReference(DeltaReference? reference)
    {
        if (reference is null
            || reference.PositionStep <= 0
            || reference.TimesSeconds.Count < 2
            || reference.LapTimeSeconds <= 0)
        {
            this._planReference = null;
            this._planReferenceTotal = 0;
            this._planUntilSessionBest = false;
            return;
        }

        this._planUntilSessionBest = reference.UntilSessionBest;

        // Positions are known by construction — the curve stores only the times — and a
        // positive step makes them strictly ascending, which the interpolation requires.
        (double Pos, double Time)[] samples = new (double Pos, double Time)[reference.TimesSeconds.Count];
        for (int i = 0; i < samples.Length; i++)
        {
            samples[i] = (i * reference.PositionStep, reference.TimesSeconds[i]);
        }

        this._planReference = samples;
        this._planReferenceTotal = reference.LapTimeSeconds;
    }

    private void BeginLap(int lapNumber, bool outLap)
    {
        this._haveLap = true;
        this._lapNumber = lapNumber;
        this._outLap = outLap;
        this._current.Clear();
    }

    /// <summary>
    /// The lap just finished, to wait for its time, or null when it cannot become the reference:
    /// its trace does not span the lap, or the game said at the line that it did not count
    /// (<paramref name="lapValid"/>, as LapHistoryRecorder judges it). Not the frames on the way:
    /// LMU reports a lap invalid for stretches of a clean lap, and latching that kept every lap out
    /// and the target fixed. A lap that crossed the line <paramref name="underReview"/> waits for
    /// the verdict as well (<see cref="LapState.IsUnderReview"/>).
    /// </summary>
    private PendingLap? FinishedLap(bool lapValid, bool underReview, DateTimeOffset crossedAt)
    {
        if (!(lapValid || underReview)
            || this._current.Count < CompleteMinSamples
            || this._current[0].Pos > CompleteStartMax
            || this._current[^1].Pos < CompleteEndMin)
        {
            return null;
        }

        return new PendingLap(this._current.ToArray(), crossedAt, crossedAt, underReview);
    }

    /// <summary>Notes when the game reports a new lap time.</summary>
    private void ObserveLapTime(TelemetryFrame frame)
    {
        double lapTime = frame.Lap.LastLapTime;
        if (this._lapTimeSeen is { } seen && lapTime > 0 && lapTime != seen)
        {
            this._lapTimeChangedAt = frame.Timestamp;
        }

        this._lapTimeSeen = lapTime;
    }

    /// <summary>
    /// Adopts the waiting lap once its time has arrived: a new time reported within
    /// <see cref="CrossingSkew"/> of the line, before or after it, as LapHistoryRecorder files laps.
    /// The crossing frame can still carry the lap before's time, which would pair this lap's trace
    /// with another lap's time. A lap that gets no time in that window was not timed (an out lap)
    /// and is dropped. Then only the first reference or a strictly faster lap is adopted. A lap
    /// that crossed the line under review is held until the verdict, dropped if the game takes it
    /// away, and given the same window from a forgiving one.
    /// </summary>
    private void SettlePendingLap(TelemetryFrame frame)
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

            if (!frame.Lap.LastLapValid)
            {
                this._pending = null;
                return;
            }

            pending = pending with { UnderReview = false, WaitsFrom = frame.Timestamp };
            this._pending = pending;
        }

        double lapTime = frame.Lap.LastLapTime;
        bool timed = this._lapTimeChangedAt is { } changedAt && changedAt >= pending.CrossedAt - CrossingSkew && lapTime > 0;
        if (timed)
        {
            this._pending = null;
            this._lapTimeChangedAt = null;
            if (!this._manualReference && (this._reference is null || lapTime < this._referenceTotal))
            {
                this._reference = pending.Trace;
                this._referenceTotal = lapTime;
            }
        }
        else if (frame.Timestamp - pending.WaitsFrom > CrossingSkew)
        {
            this._pending = null;
        }
    }

    private void EndStint()
    {
        this._haveLap = false;
        this._current.Clear();
        this._pending = null;
        this._prevPos = 0;
    }

    private void ResetAll()
    {
        this.EndStint();
        this._reference = null;
        this._referenceTotal = 0;
        this._lastDelta = 0;
        // The plan reference goes too: it is a lap of the venue that just changed, so it no
        // longer describes anything about what is being driven. Its owner re-delivers it at
        // the next start/finish line if it still applies.
        this._planReference = null;
        this._planReferenceTotal = 0;
        // Manual pin and continuity markers are cleared on a true restart.
        this._manualReference = false;
        this._track = "";
        this._session = SessionType.Unknown;
    }

    private static double ReferenceTimeAt((double Pos, double Time)[] samples, double total, double pos)
    {
        if (pos <= samples[0].Pos)
        {
            return samples[0].Time;
        }

        if (pos >= samples[^1].Pos)
        {
            return total; // past the last sample ⇒ the full lap time
        }

        // Binary search for the bracketing interval (positions are strictly ascending).
        int lo = 0;
        int hi = samples.Length - 1;
        while (hi - lo > 1)
        {
            int mid = (lo + hi) / 2;
            if (samples[mid].Pos <= pos)
            {
                lo = mid;
            }
            else
            {
                hi = mid;
            }
        }

        (double p0, double t0) = samples[lo];
        (double p1, double t1) = samples[hi];
        double span = p1 - p0;
        if (span <= PosEpsilon)
        {
            return t0; // degenerate interval guard (should not happen post-append guard)
        }

        return t0 + (t1 - t0) * ((pos - p0) / span);
    }

    private static double NonNegative(double value) => value > 0 ? value : 0;

    private static double Sanitize(double value) => double.IsFinite(value) ? value : 0;

    /// <summary>A finished lap waiting for its time from <see cref="WaitsFrom"/> (the line, or a forgiving verdict) and, while <see cref="UnderReview"/>, for the verdict.</summary>
    private sealed record PendingLap((double Pos, double Time)[] Trace, DateTimeOffset CrossedAt, DateTimeOffset WaitsFrom, bool UnderReview);
}
