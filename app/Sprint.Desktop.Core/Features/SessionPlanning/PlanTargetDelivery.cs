using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Dashes;
using Sprint.Desktop.Features.Live;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>
/// Carries the active plan's targets to the wheel (#189), split by what each target
/// physically needs: the chosen lap's reference curve as a <see cref="DeltaReference"/> for
/// <see cref="DeltaTracker"/>, and everything scalar as <see cref="DashTargets"/> for the
/// <c>target.*</c> dash bindings.
/// <para>
/// <b>Everything latches at the start/finish line.</b> A target that flipped mid-lap would
/// have the rest of that lap measured against something it was never driven with, so a change
/// is held until the lap-number increment — the same instant <see cref="DeltaTracker"/> keys
/// its own lap boundary off. The one exception is that there is no lap in progress to protect:
/// out of the car, or on the first frame of a stint, a pending target applies at once.
/// </para>
/// <para>
/// <b>Without a target the delta runs against your fastest lap.</b> A session with no plan target
/// (practice, or no plan) is measured against the driver's own fastest valid lap with a line for
/// the game, car and track being driven, from any session, so the delta is there from the first
/// lap. Laps are saved as they are completed, so a faster one takes over from the next line. By
/// default (<paramref name="untilSessionBest"/>, the driver's <c>DeltaBaseline</c>) that lap only
/// stands in until the session has a valid lap of its own; then the session's fastest takes over.
/// Without a plan the fuel target is likewise your usual fuel per lap there, the median the
/// planner's Race card would show for that car and track.
/// </para>
/// <para>
/// <b>The engineer's targets win over the plan's.</b> A target lap time the engineer sent over
/// the live link (<c>engineerTarget</c>) replaces the plan's <see cref="DashTargets.LapTimeSeconds"/>
/// from the next line, for as long as the link lasts. It is a number, not a lap, so the delta's
/// reference curve stays the plan's lap or your fastest. A fuel per lap the engineer sent
/// (<c>engineerFuel</c>) replaces the plan's <see cref="DashTargets.FuelPerLapLiters"/> the same way.
/// </para>
/// <para>
/// <b>The stint's fuel is worked out at the line.</b> In a race on a plan with stints,
/// <see cref="DashTargets.StintFuelSpareLiters"/> is the fuel in the tank there less the fuel per lap
/// in force for every lap left in the planned stint, the one just started included. The stints are
/// the plan's race fuel as <see cref="ResolveReferences"/> last worked it out, laid over the race's
/// laps like the pit wall's stint tile (<see cref="RaceFuelEstimate.StintEndLap"/>).
/// </para>
/// <para>
/// This is the only latch. <see cref="DeltaTracker.SetPlanReference"/> applies immediately and
/// is called from here, so "when does a target change take effect" is decided in one place
/// rather than once per delivery route.
/// </para>
/// </summary>
/// <remarks>
/// <see cref="Observe"/> is not thread-safe and not required to be: it is driven from the
/// frame-ingest path, the same place the planner and the lap-history recorder are fed from. The
/// resulting reference is marshalled onto the telemetry reader thread by
/// <see cref="TelemetryEngine.RequestPlanReference"/>. <see cref="ResolveReferences"/> is the one
/// member for other threads.
/// </remarks>
/// <param name="activePlan">
/// What the plan holding the active slot aims at, or null. A plan that is neither armed nor
/// tracking is not aiming at anything, so the caller — not this service — decides what "active"
/// means. Called from the telemetry loop and the state poll alike, so the caller copies it out
/// under the planner's lock (<c>planner.ReadActive(PlanTargetDelivery.Aim.Of)</c>).
/// </param>
/// <param name="history">
/// The corpus the chosen lap's curve is read back from, by <see cref="ResolveReferences"/> only. A
/// target lap no resolve has found yet (the host just started, or the target was just chosen) has
/// no reference at the line: <see cref="DeltaTracker"/> stays on its own session best until the
/// first line after a resolve has found it.
/// </param>
/// <param name="fuelHistory">
/// Where a plan that leaves its fuel per lap to the driver's laps, or a session without a plan,
/// gets the figure from; without it neither has a fuel target. Read through
/// <see cref="IFuelHistorySource.Cached"/> only, which the state poll keeps warm by asking for every
/// plan's race fuel and <see cref="ResolveReferences"/> for the car and track being driven. A cold cache at the line
/// (the host just started, or a car or track no poll has asked about yet) means no fuel target yet: it fills in at the
/// next line after a poll has worked the figure out, as does a median a new lap moved.
/// </param>
/// <param name="untilSessionBest">
/// Whether your fastest lap ever only stands in for the delta until the session has a valid lap of
/// its own (the driver's <c>DeltaBaseline</c>, read at every line). True when not given.
/// </param>
public sealed class PlanTargetDelivery(
    Func<PlanTargetDelivery.Aim?> activePlan,
    ILapHistoryStore history,
    IFuelHistorySource? fuelHistory = null,
    Func<double?>? engineerTarget = null,
    Func<double?>? engineerFuel = null,
    Func<bool>? untilSessionBest = null)
{
    private readonly Func<bool> _untilSessionBest = untilSessionBest ?? (() => true);

    private readonly Func<double?> _engineerTarget = engineerTarget ?? (() => null);

    private readonly Func<double?> _engineerFuel = engineerFuel ?? (() => null);

    private readonly IFuelHistorySource _fuelHistory = fuelHistory ?? NoFuelHistorySource.Instance;

    private readonly Func<Aim?> _activePlan =
        activePlan ?? throw new ArgumentNullException(nameof(activePlan));

    private readonly ILapHistoryStore _history =
        history ?? throw new ArgumentNullException(nameof(history));

    // The segment kinds a plan holds targets for (KindFor).
    private static readonly SegmentKind[] TargetedKinds = [SegmentKind.Qualifying, SegmentKind.Race];

    private static readonly IReadOnlyDictionary<(string SessionId, int LapNumber), LapReferenceCurve> NoCurves =
        new Dictionary<(string SessionId, int LapNumber), LapReferenceCurve>();

    // The reference curves of the active plan's target laps, as the last ResolveReferences found
    // them. Replaced whole and never changed after, so the telemetry loop reads it without a lock.
    private volatile IReadOnlyDictionary<(string SessionId, int LapNumber), LapReferenceCurve> _curves = NoCurves;

    // The driver's fastest lap for the context being driven, as the last ResolveReferences found
    // it; null without one. Replaced whole, read by the telemetry loop without a lock.
    private volatile FastestLap? _fastest;

    // The active plan's race fuel (its stints), as the last ResolveReferences worked it out, with
    // the plan figures it rests on; null without an active plan. Replaced whole, read by the
    // telemetry loop without a lock.
    private volatile PlannedRace? _race;

    // The game, car and track being driven, as the telemetry loop last saw them; read by
    // ResolveReferences. Null until a frame names all three.
    private volatile LapHistoryContext? _driving;

    // One resolve at a time, so an older corpus read can never replace a newer one's curves.
    private readonly Lock _resolveGate = new();

    // The lap the latch is waiting out. Absent means no lap is in progress, so the next
    // frame applies whatever is pending straight away.
    private int? _lap;
    private string _track = "";
    private SessionType _sessionType = SessionType.Unknown;

    /// <summary>
    /// The scalar targets in force, for <see cref="DashBindingContext"/>. Never null; an unset
    /// member means no target was planned, which is not the same claim as zero.
    /// </summary>
    public DashTargets Targets { get; private set; } = DashTargets.None;

    /// <summary>
    /// The reference lap in force, or null when the driver's target cannot honestly drive a
    /// position-relative delta — an imported lap, a manual time, or a lap whose curve is no
    /// longer in the corpus — or when <see cref="ResolveReferences"/> has not found the lap's
    /// curve yet. Null leaves <see cref="DeltaTracker"/> on its own session best rather than
    /// inventing a pro-rata trace from a single number.
    /// </summary>
    public DeltaReference? Reference { get; private set; }

    /// <summary>
    /// Takes one telemetry frame and returns true when the latch fired, i.e. when
    /// <see cref="Targets"/> and <see cref="Reference"/> were (re)applied and the caller must
    /// push <see cref="Reference"/> into the tracker.
    /// <para>
    /// It fires on every lap boundary rather than only on a change, so a tracker that dropped
    /// its state (a session restart, a venue change) is back in step one lap later instead of
    /// silently comparing against the session best for the rest of the run.
    /// </para>
    /// </summary>
    public bool Observe(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);

        // A different venue or session type is a different set of targets and a different
        // lap in progress; nothing is being protected across that boundary.
        if (!string.Equals(frame.Session.Track, this._track, StringComparison.Ordinal)
            || frame.Session.SessionType != this._sessionType
            || !frame.Session.InCar)
        {
            this._lap = null;
        }

        this._track = frame.Session.Track;
        this._sessionType = frame.Session.SessionType;
        this.NoteDriving(frame.Session);

        if (!frame.Session.InCar)
        {
            // Out of the car there is no lap to spoil, so a pending change lands now and the
            // driver rejoins already on the new target.
            this.Apply(frame);
            return true;
        }

        // Still on the lap the latch is waiting out.
        if (this._lap is { } previous && frame.Lap.CurrentLap == previous)
        {
            return false;
        }

        // Any other lap number is a new lap to measure: an increment at the line, or a
        // restart/teleport going backwards, which also ended the lap that was in progress.
        this._lap = frame.Lap.CurrentLap;
        this.Apply(frame);
        return true;
    }

    private void Apply(TelemetryFrame frame)
    {
        Aim? aim = this._activePlan();
        PlanTarget? target = KindFor(frame.Session.SessionType) is { } kind
            ? aim?.TargetFor(kind)
            : null;

        double? fuelPerLap = this._engineerFuel() ?? (aim is null ? this.DrivenFuelPerLap(frame.Session) : this.FuelPerLapFor(aim));
        this.Targets = new DashTargets
        {
            LapTimeSeconds = this._engineerTarget() ?? target?.LapTimeSeconds,
            FuelPerLapLiters = fuelPerLap,
            StintFuelSpareLiters = this.StintFuelSpare(aim, frame, fuelPerLap),
        };
        this.Reference = this.ReferenceFor(target, frame.Session);
    }

    // A typed figure wins (RaceFuelEstimate.TypedValue: a legacy 0 is none); a plan that left it to
    // the driver's laps gets the median the planner's Race card shows. Only the cached figure: this
    // runs on the telemetry loop, which must never read the corpus or wait on the store's lock.
    private double? FuelPerLapFor(Aim aim) =>
        RaceFuelEstimate.TypedValue(aim.FuelPerLapLiters)
        ?? this._fuelHistory.Cached(aim.Context)?.FuelPerLapLiters;

    // Without a plan: the laps' median for the car and track being driven, as cached by
    // ResolveReferences; the telemetry loop never reads the corpus itself.
    private double? DrivenFuelPerLap(SessionInfo session) =>
        this._driving is { } driving && SameContext(driving, session)
            ? this._fuelHistory.Cached(FuelContext(driving))?.FuelPerLapLiters
            : null;

    // The fuel in the tank less fuelPerLap for every lap left in the planned stint, the one just
    // started included. Null outside a race, without stints for the plan in force (a plan swapped in
    // since the last resolve has none yet), without a fuel per lap, or past the plan's last lap.
    private double? StintFuelSpare(Aim? aim, TelemetryFrame frame, double? fuelPerLap)
    {
        if (frame.Session.SessionType != SessionType.Race
            || fuelPerLap is not { } perLap
            || aim?.RaceFuel is not { } inputs
            || this._race is not { } race
            || race.Inputs != inputs)
        {
            return null;
        }

        int completed = LapsCompleted(frame);
        return race.Estimate.StintEndLap(completed) is { } endLap
            ? frame.Car.FuelLiters - (perLap * (endLap - completed))
            : null;
    }

    // The laps done at the line: the lap number the latch keys on less the one just started, or
    // scoring's count for the player where that is ahead (scoring and telemetry tick apart).
    private static int LapsCompleted(TelemetryFrame frame)
    {
        int byLap = Math.Max(0, frame.Lap.CurrentLap - 1);
        int byScoring = frame.Field?.FirstOrDefault(car => car.IsPlayer)?.LapsCompleted ?? 0;
        return Math.Max(byLap, byScoring);
    }

    private static PlanContext FuelContext(LapHistoryContext driving) => new(driving.Game, driving.CarModel, driving.TrackCourse);

    /// <summary>
    /// Finds the reference curve of each lap the active plan targets (qualifying and race) in the
    /// corpus, the driver's fastest lap for what is being driven, and the active plan's race fuel
    /// (its stints, by the planner's rule, <paramref name="liveTankLiters"/> standing in for a tank
    /// the history lacks as in <see cref="RaceFuelEstimate.ForPlans"/>), for the next line to use. Reads the whole corpus and may wait on the store's lock,
    /// so never from the telemetry loop: the host calls it on every state poll, beside asking for
    /// every plan's race fuel, which over the cached corpus costs a lookup. A changed target, or a
    /// target lap that left the corpus, is picked up by the next call.
    /// </summary>
    public void ResolveReferences(double? liveTankLiters = null)
    {
        lock (this._resolveGate)
        {
            Aim? aim = this._activePlan();
            List<(string SessionId, int LapNumber)> wanted = [];
            foreach (SegmentKind kind in TargetedKinds)
            {
                if (aim?.TargetFor(kind) is { LapSessionId: { } sessionId, LapNumber: { } lapNumber })
                {
                    wanted.Add((sessionId, lapNumber));
                }
            }

            this._race = aim?.RaceFuel is { } inputs
                ? new PlannedRace(inputs, RaceFuelEstimate.ForInputs(inputs, this._fuelHistory.ForRace(inputs.Context), liveTankLiters))
                : null;

            IReadOnlyList<LapHistorySession> corpus = this._history.LoadAll();
            this._fastest = this._driving is { } driving ? Fastest(corpus, driving) : null;
            if (this._driving is { } drivenHere)
            {
                // Keeps the no-plan fuel target's figure warm (DrivenFuelPerLap).
                this._fuelHistory.ForRace(FuelContext(drivenHere));
            }

            if (wanted.Count == 0)
            {
                this._curves = NoCurves;
                return;
            }

            Dictionary<(string SessionId, int LapNumber), LapReferenceCurve> curves = [];
            foreach ((string sessionId, int lapNumber) in wanted)
            {
                // The tier is read off the lap in the corpus, never off the flag stored on the
                // target: the target records what was true when it was chosen, and the lap is
                // what is actually there to be measured against now.
                LapHistoryRecord? lap = corpus
                    .FirstOrDefault(session => string.Equals(session.Id, sessionId, StringComparison.Ordinal))
                    ?.Laps.FirstOrDefault(record => record.LapNumber == lapNumber);

                if (lap is { HasReferenceCurve: true, ReferenceCurve: { } curve })
                {
                    curves[(sessionId, lapNumber)] = curve;
                }
            }

            this._curves = curves;
        }
    }

    // Only a curve ResolveReferences already found: this runs on the telemetry loop, which must
    // never read the corpus or wait on the store's lock.
    private DeltaReference? ReferenceFor(PlanTarget? target, SessionInfo session)
    {
        if (target is null)
        {
            return this._fastest is { } fastest && SameContext(fastest.Context, session)
                ? new DeltaReference { PositionStep = fastest.Curve.PositionStep, TimesSeconds = fastest.Curve.TimesSeconds, LapTimeSeconds = fastest.LapTimeSeconds, UntilSessionBest = this._untilSessionBest() }
                : null;
        }

        if (target is not { LapSessionId: { } sessionId, LapNumber: { } lapNumber }
            || !this._curves.TryGetValue((sessionId, lapNumber), out LapReferenceCurve? curve))
        {
            return null;
        }

        return new DeltaReference
        {
            PositionStep = curve.PositionStep,
            TimesSeconds = curve.TimesSeconds,
            // The target's own time, not the lap record's: they are the same lap, and the
            // target is the number the driver was shown when they chose it.
            LapTimeSeconds = target.LapTimeSeconds,
        };
    }

    /// <summary>Remembers the game, car and track being driven, by the names laps are filed under (<see cref="CarNames"/>).</summary>
    private void NoteDriving(SessionInfo session)
    {
        if (string.IsNullOrWhiteSpace(session.Game) || string.IsNullOrWhiteSpace(session.Track) || string.IsNullOrWhiteSpace(session.Car))
            return;
        if (this._driving is { } known && SameContext(known, session))
            return;
        this._driving = new LapHistoryContext { Game = session.Game, TrackCourse = session.Track, CarModel = CarNames.Of(session) };
    }

    private static bool SameContext(LapHistoryContext context, SessionInfo session) =>
        context.Game == session.Game && context.TrackCourse == session.Track && context.CarModel == CarNames.Of(session);

    /// <summary>The driver's own fastest valid lap with a line in <paramref name="context"/>; friends' shared laps do not count.</summary>
    private static FastestLap? Fastest(IReadOnlyList<LapHistorySession> corpus, LapHistoryContext context)
    {
        FastestLap? fastest = null;
        foreach (LapHistorySession session in corpus)
        {
            if (session.SharedFrom is not null
                || session.Context.Game != context.Game
                || session.Context.TrackCourse != context.TrackCourse
                || session.Context.CarModel != context.CarModel)
            {
                continue;
            }

            foreach (LapHistoryRecord lap in session.Laps)
            {
                if (lap is { IsValid: true, HasReferenceCurve: true, ReferenceCurve: { } curve, LapTimeSeconds: > 0 }
                    && (fastest is null || lap.LapTimeSeconds < fastest.LapTimeSeconds))
                {
                    fastest = new FastestLap(context, curve, lap.LapTimeSeconds);
                }
            }
        }

        return fastest;
    }

    private sealed record FastestLap(LapHistoryContext Context, LapReferenceCurve Curve, double LapTimeSeconds);

    private sealed record PlannedRace(PlanFuelInputs Inputs, RaceFuelEstimate Estimate);

    // The planner only ever holds a qualifying and a race set, so practice, warmup and an
    // unreported session type get no target rather than the nearest one.
    private static SegmentKind? KindFor(SessionType sessionType) => sessionType switch
    {
        SessionType.Qualify => SegmentKind.Qualifying,
        SessionType.Race => SegmentKind.Race,
        _ => null,
    };

    /// <summary>
    /// What the delivery reads off the active plan, copied out so it is never read while a
    /// <c>plan.*</c> command changes the plan on another thread. The targets are kept by
    /// reference: a target is replaced whole when the driver picks another, never changed in place.
    /// <see cref="RaceFuel"/> is what the plan's race fuel is worked out from; null leaves the race
    /// without stints.
    /// </summary>
    public sealed record Aim(PlanContext Context, double? FuelPerLapLiters, PlanTarget? Qualifying, PlanTarget? Race, PlanFuelInputs? RaceFuel = null)
    {
        /// <summary>Copies what the delivery needs off <paramref name="plan"/>; call it under the planner's lock.</summary>
        public static Aim Of(SessionPlan plan) => new(
            new PlanContext(plan.Game, plan.Car, plan.Track),
            plan.FuelPerLapLiters,
            plan.TargetsFor(SegmentKind.Qualifying)?.LapTime,
            plan.TargetsFor(SegmentKind.Race)?.LapTime,
            new PlanFuelInputs(
                new PlanContext(plan.Game, plan.Car, plan.Track),
                plan.RaceLengthFormat,
                plan.RaceLengthValue,
                plan.FuelReserveLaps,
                plan.AvgLapTimeSeconds,
                plan.FuelPerLapLiters,
                plan.TankLimitLiters,
                plan.VirtualEnergyPercent));

        /// <summary>The lap-time target for <paramref name="kind"/>, or null when none was chosen.</summary>
        public PlanTarget? TargetFor(SegmentKind kind) => kind switch
        {
            SegmentKind.Qualifying => this.Qualifying,
            SegmentKind.Race => this.Race,
            _ => null,
        };
    }
}
