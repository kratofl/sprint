using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Diagnostics;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>Fields needed to create a new plan. Defaults mirror the intended global defaults (#103).</summary>
public sealed record CreatePlanRequest
{
    public string Name { get; init; } = "";
    public string Game { get; init; } = "";
    public string Car { get; init; } = "";
    public string Track { get; init; } = "";

    /// <summary>Which creation flow this came from. Defaults to the full sheet.</summary>
    public PlanMode Mode { get; init; } = PlanMode.Planned;

    /// <summary>What kind of race it is for; null when the creating flow does not say.</summary>
    public PlanKind? Kind { get; init; }

    public bool QualifyingIncluded { get; init; } = true;
    public RaceLengthFormat RaceLengthFormat { get; init; } = RaceLengthFormat.Unknown;
    public double RaceLengthValue { get; init; }
    public int FuelReserveLaps { get; init; } = 1;
    public double? AvgLapTimeSeconds { get; init; }
    public double? FuelPerLapLiters { get; init; }
    public double? TankLimitLiters { get; init; }
    public int? VirtualEnergyPercent { get; init; }
    public string Notes { get; init; } = "";
    public IReadOnlyList<string> SetupReferences { get; init; } = [];
}

/// <summary>
/// The Session Planner's frontend-facing service (#99): plan lifecycle
/// (create/list/update/delete), the single active-tracking slot, and live-telemetry
/// ingestion — all above a storage-agnostic <see cref="ISessionPlanStore"/> so the UI
/// never touches persistence details. It is game-agnostic: it consumes only the unified
/// <see cref="TelemetryFrame"/> contract, never a <c>Sprint.Games</c> structure.
/// </summary>
public sealed class SessionPlannerService
{
    private const string RaceFormatMismatchWarning = "race-format-mismatch";

    // How long the game has to report a session before an armed plan opens it.
    private static readonly TimeSpan AutoStartHold = TimeSpan.FromSeconds(1);

    // How long the game has to be elsewhere before an active plan lets go (or finishes), and before
    // a car and track the driver turned a plan down at, or a plan ended at, can pick one up again.
    private static readonly TimeSpan LetGoHold = TimeSpan.FromSeconds(5);

    // A longer gap between two frames breaks a hold (ContinuousHold): a frame, a pause, then another
    // frame is not the game holding anything for the time in between.
    private static readonly TimeSpan MaxFrameGap = TimeSpan.FromSeconds(1);

    private readonly ISessionPlanStore _store;
    private readonly ILog _log;
    private readonly Func<DateTimeOffset> _clock;
    private readonly Func<string> _idFactory;
    private readonly Func<bool> _warnOnRaceFormatMismatch;
    private readonly List<SessionPlan> _plans;

    // The host drives this service from two independent threads: the telemetry ingest loop
    // (Ingest, and ReadActive through PlanTargetDelivery) and HTTP plan.* command handlers,
    // which Kestrel can dispatch concurrently. Every public entry point locks on this, so the
    // plan list and the single active slot are never read or mutated half-updated. A plain
    // Monitor lock is fine here (laps complete roughly once a minute; plan.* commands are rarer
    // still), and it is reentrant, so one locked method calling another on the same thread
    // (e.g. Ingest -> StartTracking, ReleaseActiveSlot -> Disarm) just re-enters it.
    private readonly object _gate = new();

    private string? _activePlanId;
    private int _lastSeenLap;
    private bool _lastSeenLapIsValid = true;
    private SessionType _autoStartCandidate = SessionType.Unknown;
    private readonly ContinuousHold _autoStartHold = new();
    private readonly ContinuousHold _leftHold = new();

    // Where no draft is picked up for now — the driver said "Not this one" there (Decline), or a plan
    // just ended there (End) — and how long the game has been elsewhere since. In memory only: a
    // restart forgets it.
    private PlanPlace? _declined;
    private readonly ContinuousHold _declinedElsewhere = new();

    /// <param name="warnOnRaceFormatMismatch">
    /// Read on every race-format check, so turning the setting off stops new warnings at once
    /// (<see cref="Runtime.SessionPlannerSettings.WarnOnRaceFormatMismatch"/>). Omitted means on.
    /// </param>
    public SessionPlannerService(
        ISessionPlanStore store,
        ILog? log = null,
        Func<DateTimeOffset>? clock = null,
        Func<string>? idFactory = null,
        Func<bool>? warnOnRaceFormatMismatch = null)
    {
        this._store = store;
        this._log = log ?? NullLog.Instance;
        this._clock = clock ?? (() => DateTimeOffset.UtcNow);
        this._idFactory = idFactory ?? (() => Guid.NewGuid().ToString("N"));
        this._warnOnRaceFormatMismatch = warnOnRaceFormatMismatch ?? (() => true);

        this._plans = this._store.LoadAll()
            .OrderByDescending(plan => plan.CreatedAt)
            .ToList();

        this._activePlanId = this._store.LoadActivePlanId();
        this.ReconcileActiveSlot();
    }

    /// <summary>All plans, newest first, including completed history. A snapshot copy, so a
    /// caller enumerating it never races the ingest loop's or another request's mutation.</summary>
    public IReadOnlyList<SessionPlan> Plans
    {
        get { lock (this._gate) { return this._plans.ToList(); } }
    }

    /// <summary>The single active (armed or tracking) plan, or <c>null</c>.</summary>
    public SessionPlan? ActivePlan
    {
        get
        {
            lock (this._gate)
            {
                return this._activePlanId is null ? null : this._plans.FirstOrDefault(plan => plan.Id == this._activePlanId);
            }
        }
    }

    /// <summary>
    /// Reads the active plan under the planner's lock, so a reader on another thread (the live
    /// link sharing it) never sees it half-updated by the ingest loop. Null without an active plan.
    /// </summary>
    public T? ReadActive<T>(Func<SessionPlan, T> read)
        where T : class
    {
        lock (this._gate)
        {
            return this.ActivePlan is { } plan ? read(plan) : null;
        }
    }

    public SessionPlan? Find(string planId)
    {
        lock (this._gate)
        {
            return this._plans.FirstOrDefault(plan => plan.Id == planId);
        }
    }

    /// <summary>
    /// Creates a new draft plan and persists it. Does not claim the active slot. Lifts a
    /// <see cref="Decline"/>: a plan made now is one the driver wants, so the game at its car and
    /// track picks it up.
    /// </summary>
    public SessionPlan CreatePlan(CreatePlanRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        SessionPlan plan = new SessionPlan
        {
            Id = this._idFactory(),
            Name = string.IsNullOrWhiteSpace(request.Name) ? DerivedName(request.Track, request.Car) : request.Name.Trim(),
            Game = request.Game,
            Car = request.Car,
            Track = request.Track,
            Status = PlanStatus.Draft,
            Mode = request.Mode,
            Kind = request.Kind,
            QualifyingIncluded = request.QualifyingIncluded,
            RaceLengthFormat = request.RaceLengthFormat,
            RaceLengthValue = request.RaceLengthValue,
            FuelReserveLaps = Math.Max(0, request.FuelReserveLaps),
            AvgLapTimeSeconds = request.AvgLapTimeSeconds,
            FuelPerLapLiters = request.FuelPerLapLiters,
            TankLimitLiters = request.TankLimitLiters,
            VirtualEnergyPercent = request.VirtualEnergyPercent,
            Notes = request.Notes,
            SetupReferences = [.. request.SetupReferences],
            CreatedAt = this._clock(),
        };

        lock (this._gate)
        {
            this._plans.Insert(0, plan);
            this._store.Save(plan);
            this.ForgetDeclined();
        }

        this._log.Info($"Created session plan '{plan.Id}' ({plan.Game}/{plan.Track})");
        return plan;
    }

    /// <summary>
    /// What an unnamed plan is called: where and what it is for (<c>Track – Car</c>), so the plan
    /// list stays readable.
    /// </summary>
    public static string DerivedName(string track, string car)
    {
        string[] parts = new[] { track.Trim(), car.Trim() }
            .Where(part => part.Length > 0)
            .ToArray();
        return parts.Length == 0 ? "New Session Plan" : string.Join(" – ", parts);
    }

    /// <summary>Persists edits to an existing plan (metadata, notes, setup references, etc.).</summary>
    public void UpdatePlan(SessionPlan plan)
    {
        ArgumentNullException.ThrowIfNull(plan);
        lock (this._gate)
        {
            int index = this._plans.FindIndex(existing => existing.Id == plan.Id);
            if (index < 0)
            {
                throw new InvalidOperationException($"No session plan with id '{plan.Id}' exists.");
            }

            this._plans[index] = plan;
            this._store.Save(plan);
        }
    }

    /// <summary>
    /// Sets, or with null clears, <paramref name="plan"/>'s lap-time target and saves it, under the
    /// planner's lock: other threads read the active plan's targets through <see cref="ReadActive{T}"/>
    /// (the state poll, the telemetry loop), and must never enumerate them mid-change.
    /// </summary>
    public void SetLapTimeTarget(SessionPlan plan, SegmentKind kind, PlanTarget? target)
    {
        ArgumentNullException.ThrowIfNull(plan);
        lock (this._gate)
        {
            plan.SetLapTimeTarget(kind, target);
            this.UpdatePlan(plan);
        }
    }

    /// <summary>
    /// Moves plans filed under a car's former name to its current one (<see cref="StoredCarNames.FormerNames"/>),
    /// so they keep matching the history they plan against. Returns how many plans it rewrote.
    /// </summary>
    public int RenameCars(IReadOnlyDictionary<string, string> currentNames)
    {
        ArgumentNullException.ThrowIfNull(currentNames);
        int renamed = 0;
        lock (this._gate)
        {
            foreach (SessionPlan plan in this._plans)
            {
                if (currentNames.TryGetValue(plan.Car, out string? current) && !string.Equals(current, plan.Car, StringComparison.Ordinal))
                {
                    plan.Car = current;
                    this._store.Save(plan);
                    renamed++;
                }
            }
        }

        return renamed;
    }

    /// <summary>Deletes a plan. If it held the active slot, the slot is cleared.</summary>
    public void DeletePlan(string planId)
    {
        lock (this._gate)
        {
            int index = this._plans.FindIndex(plan => plan.Id == planId);
            if (index < 0)
            {
                return;
            }

            this._plans.RemoveAt(index);
            this._store.Delete(planId);
            if (this._activePlanId == planId)
            {
                this.ClearActiveSlot();
            }
        }
    }

    /// <summary>
    /// Claims the single active slot for <paramref name="planId"/> and marks it armed,
    /// waiting for a manual or telemetry-driven start: the driver's "Follow this plan". Throws if
    /// a different plan already holds the slot, or if the plan is neither a draft nor already
    /// armed — a plan that is tracking or over is not started again. Arming by hand also lifts a
    /// <see cref="Decline"/>: the driver has picked the plan they want.
    /// </summary>
    public void Arm(string planId)
    {
        lock (this._gate)
        {
            SessionPlan plan = this.Require(planId);
            if (plan.Status is not (PlanStatus.Draft or PlanStatus.Armed))
            {
                throw new InvalidOperationException($"Session plan '{plan.Id}' is {plan.Status}; only a draft plan can be followed.");
            }

            this.ArmPlan(planId);
            this.ForgetDeclined();
        }
    }

    /// <summary>
    /// The driver's "Not this one" on an armed plan: back to <see cref="PlanStatus.Draft"/> as
    /// <see cref="Disarm"/> does, and no draft at its car and track is picked up again until the
    /// game has been at another car or track for <see cref="LetGoHold"/> — otherwise the next frame
    /// would arm it again — or the driver follows a plan (<see cref="Arm"/>) or makes one
    /// (<see cref="CreatePlan"/>). A no-op unless the plan is armed.
    /// </summary>
    public void Decline(string planId)
    {
        lock (this._gate)
        {
            SessionPlan plan = this.Require(planId);
            if (plan.Status != PlanStatus.Armed)
            {
                return;
            }

            this.DeclinePlace(plan);
            this.Disarm(plan.Id);
        }
    }

    private void ArmPlan(string planId)
    {
        SessionPlan plan = this.Require(planId);
        this.ClaimActiveSlot(plan);
        plan.Status = PlanStatus.Armed;
        this._store.Save(plan);
        this._log.Info($"Armed session plan '{plan.Id}'");
    }

    /// <summary>
    /// Backs out of an arm: releases the active slot and returns the plan to
    /// <see cref="PlanStatus.Draft"/>. Draft rather than Abandoned, because nothing was
    /// recorded — a mis-click must not permanently retire an untouched plan, and history
    /// must not list sessions that never happened. A no-op unless the plan is armed.
    /// </summary>
    public void Disarm(string planId)
    {
        lock (this._gate)
        {
            SessionPlan plan = this.Require(planId);
            if (plan.Status != PlanStatus.Armed)
            {
                return;
            }

            plan.Status = PlanStatus.Draft;
            this._store.Save(plan);
            if (this._activePlanId == plan.Id)
            {
                this.ClearActiveSlot();
            }

            this._log.Info($"Disarmed session plan '{plan.Id}'");
        }
    }

    /// <summary>
    /// Frees the single active slot whatever state holds it — disarming an armed plan,
    /// stopping a tracking one. Used by the UI's explicit takeover, so activating a
    /// different plan never has to trigger the double-claim exception.
    /// </summary>
    public void ReleaseActiveSlot()
    {
        lock (this._gate)
        {
            SessionPlan? plan = this.ActivePlan;
            if (plan is null)
            {
                return;
            }

            if (plan.Status == PlanStatus.Armed)
            {
                this.Disarm(plan.Id);
                return;
            }

            this.StopTracking(plan.Id);
        }
    }

    /// <summary>
    /// Starts tracking a <paramref name="kind"/> segment for the plan, opening a segment
    /// and claiming the active slot. Enforces exactly one actively tracked plan. Reuses an
    /// already-open segment of the same kind rather than opening a duplicate.
    /// </summary>
    public PlanSegment StartTracking(string planId, SegmentKind kind, SegmentSource source = SegmentSource.Manual)
    {
        lock (this._gate)
        {
            SessionPlan plan = this.Require(planId);
            this.ClaimActiveSlot(plan);

            DateTimeOffset now = this._clock();
            plan.StartedAt ??= now;
            plan.Status = PlanStatus.Tracking;

            PlanSegment segment = OpenSegment(plan)
                ?? this.AppendSegment(plan, kind, source, now);

            // If a different-kind segment was open (e.g. moving Q -> R), close it first.
            if (segment.Kind != kind)
            {
                segment.ActualEnd = now;
                segment = this.AppendSegment(plan, kind, source, now);
            }

            this._lastSeenLap = 0;
            this._lastSeenLapIsValid = true;
            this._store.Save(plan);
            this._log.Info($"Started tracking {kind} for session plan '{plan.Id}'");
            return segment;
        }
    }

    /// <summary>
    /// Stops tracking: the driver's Finish. Completes the plan however far it got (see
    /// <see cref="End"/>). Always available while a plan is active.
    /// </summary>
    public void StopTracking(string planId)
    {
        lock (this._gate)
        {
            this.End(this.Require(planId), PlanStatus.Completed);
        }
    }

    /// <summary>
    /// Ends a plan as <paramref name="status"/>: closes the open segment and releases the active
    /// slot. No draft at its car and track is picked up until the game has been elsewhere (as after
    /// a <see cref="Decline"/>): the game is likely still there, and the next frame would otherwise
    /// arm the next plan straight away.
    /// </summary>
    private void End(SessionPlan plan, PlanStatus status)
    {
        DateTimeOffset now = this._clock();

        PlanSegment? segment = OpenSegment(plan);
        if (segment is not null)
        {
            segment.ActualEnd = now;
        }

        plan.Status = status;
        plan.EndedAt = now;
        this._store.Save(plan);

        if (this._activePlanId == plan.Id)
        {
            this.ClearActiveSlot();
        }

        this.DeclinePlace(plan);
        this._log.Info($"Stopped tracking session plan '{plan.Id}' ({status})");
    }

    /// <summary>
    /// How a plan that ended by itself is settled: Completed once its race recorded a lap (the race
    /// was driven), else Abandoned. The driver's Finish (<see cref="StopTracking"/>) is always Completed.
    /// </summary>
    private static PlanStatus Settle(SessionPlan plan) => RaceDriven(plan) ? PlanStatus.Completed : PlanStatus.Abandoned;

    /// <summary>
    /// Feeds one unified telemetry frame to the plans: a plan follows the game, nobody arms it.
    /// With no active plan, the newest draft at the game's car and track is armed; an armed plan
    /// opens its session as the game reaches it, and lets go once the game is at another car or
    /// track. A tracking plan records the live session type and each completed lap
    /// (<see cref="LapSummary"/>), warns on a race-format mismatch, and ends once the game
    /// leaves its race or its car and track (<see cref="Settle"/>). Leaving counts once it has held
    /// for <see cref="LetGoHold"/> without a break (<see cref="ContinuousHold"/>). Only frames end a
    /// plan, never their absence: LMU sends no new frame while the game is paused. Detailed
    /// high-rate trace capture is out of scope (#101).
    /// </summary>
    public void Ingest(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);
        lock (this._gate)
        {
            DateTimeOffset now = this._clock();
            this.ForgetDeclinedOnceElsewhere(frame.Session, now);

            SessionPlan? plan = this.ActivePlan;
            if (plan is null)
            {
                this.TryPickUp(frame.Session);
                return;
            }

            if (this.HasLeft(plan, frame.Session, now))
            {
                this.LetGo(plan);
                return;
            }

            // An armed plan is waiting for the sim to reach its segment. Auto-start opens the
            // segment; the frame after this one begins ingesting into it.
            if (plan.Status == PlanStatus.Armed)
            {
                this.TryAutoStart(plan, frame);
                return;
            }

            if (plan.Status != PlanStatus.Tracking)
            {
                return;
            }

            PlanSegment? segment = OpenSegment(plan);
            if (segment is null)
            {
                return;
            }

            // Qualifying is over once the game holds the race: follow it, as arming did.
            if (segment.Kind == SegmentKind.Qualifying && this.TryAutoStart(plan, frame, segment.Kind))
            {
                return;
            }

            bool dirty = this.RecordLiveContext(segment, frame);
            dirty |= this.RecordCompletedLap(segment, frame);
            dirty |= this.DetectRaceFormatMismatch(plan, segment, frame);

            if (dirty)
            {
                this._store.Save(plan);
            }
        }
    }

    /// <summary>
    /// Arms the newest draft plan made for the car and track the game is at, so the plan follows
    /// the game without being armed by hand. A frame that does not name both picks nothing, nor
    /// does the place the driver declined a plan at (<see cref="Decline"/>) or a plan just ended at
    /// (<see cref="End"/>).
    /// </summary>
    private void TryPickUp(SessionInfo session)
    {
        if (!IsKnown(session) || this._declined?.Holds(session) == true)
        {
            return;
        }

        SessionPlan? draft = this._plans
            .Where(plan => plan.Status == PlanStatus.Draft && IsAt(plan, session))
            .OrderByDescending(plan => plan.CreatedAt)
            .FirstOrDefault();
        if (draft is not null)
        {
            this.ArmPlan(draft.Id);
        }
    }

    /// <summary>
    /// Lifts a <see cref="Decline"/> once the game has been at another known car or track for
    /// <see cref="LetGoHold"/> without a break. A frame that names no place, or the declined one,
    /// starts the wait over.
    /// </summary>
    private void ForgetDeclinedOnceElsewhere(SessionInfo session, DateTimeOffset now)
    {
        if (this._declined is not { } declined)
        {
            return;
        }

        if (!IsKnown(session) || declined.Holds(session))
        {
            this._declinedElsewhere.Reset();
            return;
        }

        if (this._declinedElsewhere.Observe(now) >= LetGoHold)
        {
            this.ForgetDeclined();
        }
    }

    /// <summary>Keeps drafts at <paramref name="plan"/>'s car and track from being picked up until the game has been elsewhere.</summary>
    private void DeclinePlace(SessionPlan plan)
    {
        this._declined = new PlanPlace(plan.Game, plan.Car, plan.Track);
        this._declinedElsewhere.Reset();
    }

    private void ForgetDeclined()
    {
        this._declined = null;
        this._declinedElsewhere.Reset();
    }

    /// <summary>
    /// Whether the game has left the active plan for <see cref="LetGoHold"/> without a break: it is
    /// at another car or track, or a tracked race is over — the game holds another session, or, once
    /// the race recorded a lap, no session at all (back in its menu). A stray frame, such as one sent
    /// while a session loads, or two with a pause between them, does not count.
    /// </summary>
    private bool HasLeft(SessionPlan plan, SessionInfo session, DateTimeOffset now)
    {
        bool elsewhere = IsKnown(session) && plan.Car.Length > 0 && plan.Track.Length > 0 && !IsAt(plan, session);
        bool raceOver = OpenSegment(plan)?.Kind == SegmentKind.Race
            && session.SessionType != SessionType.Race
            && (session.SessionType != SessionType.Unknown || RaceDriven(plan));
        if (!elsewhere && !raceOver)
        {
            this._leftHold.Reset();
            return false;
        }

        return this._leftHold.Observe(now) >= LetGoHold;
    }

    /// <summary>An armed plan goes back to draft (nothing was driven); a tracking one ends, settled by <see cref="Settle"/>.</summary>
    private void LetGo(SessionPlan plan)
    {
        this._leftHold.Reset();
        if (plan.Status == PlanStatus.Armed)
        {
            this.Disarm(plan.Id);
            return;
        }

        this.End(plan, Settle(plan));
    }

    /// <summary>Whether the plan's race recorded a lap.</summary>
    private static bool RaceDriven(SessionPlan plan) => plan.Segments.Any(segment => segment.Kind == SegmentKind.Race && segment.Laps.Count > 0);

    private static bool IsKnown(SessionInfo session) => session.Track.Length > 0 && CarNames.Of(session).Length > 0;

    /// <summary>Whether a plan is for the car and track a session is at, and its game when both name one.</summary>
    private static bool IsAt(SessionPlan plan, SessionInfo session) => new PlanPlace(plan.Game, plan.Car, plan.Track).Holds(session);

    // #102 owns the full online-detection ruleset. This is the minimum #100 needs: the
    // reported session type must hold continuously for AutoStartHold before a
    // segment opens, so one spurious frame cannot start a session. Confidence stays
    // Medium — High is reserved for #102's corroborated detection. With a segment
    // already open (`current`), only a later session counts: qualifying moves on to the
    // race, never back.
    private bool TryAutoStart(SessionPlan plan, TelemetryFrame frame, SegmentKind? current = null)
    {
        SessionType reported = frame.Session.SessionType;
        SegmentKind? kind = reported switch
        {
            SessionType.Qualify when plan.QualifyingIncluded && current is null => SegmentKind.Qualifying,
            SessionType.Race when current != SegmentKind.Race => SegmentKind.Race,
            _ => (SegmentKind?)null,
        };

        if (kind is null)
        {
            this._autoStartCandidate = SessionType.Unknown;
            this._autoStartHold.Reset();
            return false;
        }

        if (this._autoStartCandidate != reported)
        {
            this._autoStartCandidate = reported;
            this._autoStartHold.Reset();
        }

        if (this._autoStartHold.Observe(this._clock()) < AutoStartHold)
        {
            return false;
        }

        PlanSegment segment = this.StartTracking(plan.Id, kind.Value, SegmentSource.Detected);
        segment.SourceConfidence = DetectionConfidence.Medium;
        this._autoStartCandidate = SessionType.Unknown;
        this._autoStartHold.Reset();
        this._store.Save(plan);
        this._log.Info($"Auto-started {kind.Value} for session plan '{plan.Id}' from detected {reported}");
        return true;
    }

    private bool RecordLiveContext(PlanSegment segment, TelemetryFrame frame)
    {
        string sessionType = frame.Session.SessionType.ToString();
        if (segment.LiveSessionType == sessionType)
        {
            return false;
        }

        segment.LiveSessionType = sessionType;
        return true;
    }

    private bool RecordCompletedLap(PlanSegment segment, TelemetryFrame frame)
    {
        int currentLap = frame.Lap.CurrentLap;
        if (this._lastSeenLap == 0)
        {
            this._lastSeenLap = currentLap;
            this._lastSeenLapIsValid = frame.Lap.IsValid;
            return false;
        }

        // A lap crossing: the just-finished lap is the one we were on. Only record it
        // when telemetry gives a completed lap time, so we never log a phantom lap 0.
        if (currentLap <= this._lastSeenLap || frame.Lap.LastLapTime <= 0)
        {
            this._lastSeenLap = Math.Max(this._lastSeenLap, currentLap);
            this._lastSeenLapIsValid = frame.Lap.IsValid;
            return false;
        }

        segment.Laps.Add(new LapSummary
        {
            LapNumber = this._lastSeenLap,
            IsValid = this._lastSeenLapIsValid,
            LapTimeSeconds = frame.Lap.LastLapTime,
            FuelRemainingLiters = frame.Car.FuelLiters,
        });

        this._lastSeenLap = currentLap;
        this._lastSeenLapIsValid = frame.Lap.IsValid;
        return true;
    }

    /// <summary>
    /// Records the race format the game reports on the race segment — the plan page shows it
    /// whatever the plan says — and warns once when it disagrees with the plan, unless the driver
    /// turned that warning off.
    /// </summary>
    private bool DetectRaceFormatMismatch(SessionPlan plan, PlanSegment segment, TelemetryFrame frame)
    {
        if (segment.Kind != SegmentKind.Race)
        {
            return false;
        }

        RaceLengthFormat detected = frame.Session.MaxLaps > 0 ? RaceLengthFormat.LapBased : RaceLengthFormat.TimeBased;
        bool changed = segment.DetectedRaceFormat != detected;
        segment.DetectedRaceFormat = detected;

        if (plan.RaceLengthFormat == RaceLengthFormat.Unknown
            || detected == plan.RaceLengthFormat
            || !this._warnOnRaceFormatMismatch())
        {
            return changed;
        }

        bool alreadyWarned = plan.Warnings.Any(warning => warning.Kind == RaceFormatMismatchWarning);
        if (alreadyWarned)
        {
            return changed;
        }

        plan.Warnings.Add(new PlanWarning
        {
            Kind = RaceFormatMismatchWarning,
            Message = $"Live telemetry reports a {detected} race, but the plan is {plan.RaceLengthFormat}.",
            CreatedAt = this._clock(),
        });
        this._log.Warn($"Race format mismatch on plan '{plan.Id}': planned {plan.RaceLengthFormat}, detected {detected}");
        return true;
    }

    private static PlanSegment? OpenSegment(SessionPlan plan) =>
        plan.Segments.FirstOrDefault(segment => segment.ActualStart is not null && segment.ActualEnd is null);

    private PlanSegment AppendSegment(SessionPlan plan, SegmentKind kind, SegmentSource source, DateTimeOffset start)
    {
        PlanSegment segment = new PlanSegment
        {
            Id = this._idFactory(),
            Kind = kind,
            Source = source,
            ActualStart = start,
        };
        plan.Segments.Add(segment);
        return segment;
    }

    private SessionPlan Require(string planId) =>
        this.Find(planId) ?? throw new InvalidOperationException($"No session plan with id '{planId}' exists.");

    private void ClaimActiveSlot(SessionPlan plan)
    {
        if (this._activePlanId is not null && this._activePlanId != plan.Id)
        {
            throw new InvalidOperationException(
                $"Session plan '{this._activePlanId}' is already active; only one plan can be active at a time.");
        }

        if (this._activePlanId != plan.Id)
        {
            this._activePlanId = plan.Id;
            this._store.SaveActivePlanId(plan.Id);
        }
    }

    private void ClearActiveSlot()
    {
        this._activePlanId = null;
        this._lastSeenLap = 0;
        this._lastSeenLapIsValid = true;
        this._autoStartCandidate = SessionType.Unknown;
        this._autoStartHold.Reset();
        this._leftHold.Reset();
        this._store.SaveActivePlanId(null);
    }

    // On startup, drop a dangling active pointer (deleted plan) and settle a plan left "tracking"
    // (a crash, or Sprint closed before the race was seen to end) so the single active slot is never
    // wedged, by the rule a plan the game left is settled by (Settle). Where the game is is unknown
    // here, so nothing is declined.
    private void ReconcileActiveSlot()
    {
        if (this._activePlanId is null)
        {
            return;
        }

        SessionPlan? active = this._plans.FirstOrDefault(plan => plan.Id == this._activePlanId);
        if (active is null)
        {
            this.ClearActiveSlot();
            return;
        }

        if (active.Status == PlanStatus.Tracking)
        {
            active.Status = Settle(active);
            active.EndedAt ??= this._clock();
            foreach (PlanSegment? open in active.Segments.Where(segment => segment.ActualStart is not null && segment.ActualEnd is null))
            {
                open.ActualEnd = active.EndedAt;
            }

            this._store.Save(active);
            this._log.Warn($"Session plan '{active.Id}' was left tracking; marked {active.Status} on startup.");
            this.ClearActiveSlot();
        }
    }

    /// <summary>A plan's car and track, and its game when it names one: what a session has to be at to be the plan's.</summary>
    private sealed record PlanPlace(string Game, string Car, string Track)
    {
        public bool Holds(SessionInfo session) =>
            string.Equals(this.Car, CarNames.Of(session), StringComparison.Ordinal)
            && string.Equals(this.Track, session.Track, StringComparison.Ordinal)
            && (this.Game.Length == 0 || session.Game.Length == 0 || string.Equals(this.Game, session.Game, StringComparison.Ordinal));
    }

    /// <summary>
    /// How long something has held over consecutive frames. A gap longer than
    /// <see cref="MaxFrameGap"/> between two frames starts it over: a paused game or a stalled
    /// feed is not the game holding anything.
    /// </summary>
    private sealed class ContinuousHold
    {
        private DateTimeOffset? _since;
        private DateTimeOffset _lastSeen;

        /// <summary>Notes a frame on which it holds; returns how long it has held without a break.</summary>
        public TimeSpan Observe(DateTimeOffset now)
        {
            DateTimeOffset since = this._since is { } held && now - this._lastSeen <= MaxFrameGap ? held : now;
            this._since = since;
            this._lastSeen = now;
            return now - since;
        }

        public void Reset() => this._since = null;
    }
}
