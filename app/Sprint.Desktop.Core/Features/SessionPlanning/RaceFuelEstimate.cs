using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>
/// What the lap-history corpus says about running one car at one track (#50): the median lap
/// time and fuel per lap over valid laps, each with how many laps it rests on, the largest
/// tank the recorder saw on that car, and the median virtual energy a lap used (the game's 0–1
/// share of a full charge; null for a car without it). Each figure is null when no lap supplies
/// it — imported laps carry a time but never fuel, so a context can have one without the other.
/// </summary>
public sealed record FuelHistoryFigures(
    double? LapTimeSeconds,
    int LapTimeLaps,
    double? FuelPerLapLiters,
    int FuelLaps,
    double? TankLiters,
    double? EnergyPerLap = null,
    int EnergyLaps = 0)
{
    public static FuelHistoryFigures None { get; } = new(null, 0, null, 0, null);

    /// <summary>Both figures an estimate needs, so a plan does not have to ask for them.</summary>
    public bool IsComplete => this.LapTimeSeconds is not null && this.FuelPerLapLiters is not null;

    /// <summary>
    /// The figures for <paramref name="context"/> over <paramref name="sessions"/>. Only valid,
    /// timed laps count (the corpus rule); <paramref name="onlyKind"/> narrows them to one session
    /// type. A lap's fuel counts only where the recorder measured it — never a session's first lap
    /// or a lap with a refuel, which it files as null. Medians, like every corpus statistic: the
    /// corpus is full of traffic laps and offs.
    /// </summary>
    public static FuelHistoryFigures From(IEnumerable<LapHistorySession> sessions, PlanContext context, HistorySessionKind? onlyKind)
    {
        ArgumentNullException.ThrowIfNull(sessions);
        ArgumentNullException.ThrowIfNull(context);
        // The corpus is keyed on exact strings; a plan without a car or track has no bucket.
        if (string.IsNullOrWhiteSpace(context.Car) || string.IsNullOrWhiteSpace(context.Track))
        {
            return None;
        }

        List<LapHistorySession> matching = sessions
            .Where(session => session.Context.Game == context.Game
                && session.Context.TrackCourse == context.Track
                && session.Context.CarModel == context.Car
                && (onlyKind is null || session.Kind == onlyKind))
            .ToList();
        List<LapHistoryRecord> valid = matching
            .SelectMany(session => session.Laps)
            .Where(lap => lap.IsValid && lap.LapTimeSeconds > 0)
            .ToList();
        List<double> times = valid.Select(lap => lap.LapTimeSeconds).ToList();
        List<double> fuel = valid.Select(lap => lap.FuelUsedLiters).OfType<double>().Where(used => used > 0).ToList();
        // The game's 0–1 share; a source that reports percent (the demo) is read on that scale, since a
        // lap cannot use more than a full charge.
        List<double> energy = valid.Select(lap => lap.VirtualEnergyUsed).OfType<double>().Where(used => used > 0)
            .Select(used => used > 1 ? used / 100 : used)
            .ToList();
        List<double> tanks = matching.Select(session => session.Context.FuelCapacityLiters).OfType<double>().Where(tank => tank > 0).ToList();

        return new FuelHistoryFigures(
            Median(times),
            times.Count,
            Median(fuel),
            fuel.Count,
            tanks.Count > 0 ? tanks.Max() : null,
            Median(energy),
            energy.Count);
    }

    private static double? Median(List<double> values)
    {
        if (values.Count == 0)
        {
            return null;
        }

        values.Sort();
        int middle = values.Count / 2;
        return values.Count % 2 == 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
    }
}

/// <summary>Where a figure in a race estimate came from.</summary>
public enum EstimateSource
{
    /// <summary>The median of the driver's own laps here.</summary>
    History,

    /// <summary>The value the driver typed into the plan, which wins over the history.</summary>
    Plan,
}

/// <summary>One figure of an estimate, its source, and how many laps it rests on (0 for the plan's own value).</summary>
public sealed record EstimateFigure(double Value, EstimateSource Source, int Laps);

/// <summary>What ends a stint first: the fuel in the tank, or the share of virtual energy the race allows.</summary>
public enum StintLimit
{
    Fuel,
    Energy,
}

/// <summary>
/// The race cut into stints: how many laps a stint lasts, the litres each stint takes, in order,
/// and whether the fuel or the virtual energy runs out first. The reserve rides in the last stint.
/// </summary>
public sealed record RaceStints(int LapsPerStint, IReadOnlyList<double> Liters, StintLimit LimitedBy = StintLimit.Fuel);

/// <summary>
/// What the plan dialogs' fuel calculator works from (<c>POST /api/planner/fuel-estimate</c>): the
/// plan's car and track, its race length and reserve, the lap time and fuel per lap as typed, and
/// the race's rules: a tank limit and the share of virtual energy allowed (null: none, the full
/// 100 %). A null figure means nothing was typed (empty, or still the pre-fill), and the lap history
/// stands in (<see cref="RaceFuelEstimate.ForInputs"/>).
/// The host builds it inside <see cref="PlanLimits"/>.
/// </summary>
public sealed record PlanFuelInputs(
    PlanContext Context,
    RaceLengthFormat RaceLengthFormat,
    double RaceLengthValue,
    int FuelReserveLaps,
    double? AvgLapTimeSeconds,
    double? FuelPerLapLiters,
    double? TankLimitLiters = null,
    int? VirtualEnergyPercent = null);

/// <summary>
/// The calculator's answer: what the lap history says about the context, which the dialogs
/// pre-fill their fields from and name under them, and the race worked out from the inputs.
/// </summary>
public sealed record PlanFuelPreview(FuelHistoryFigures History, RaceFuelEstimate Estimate);

/// <summary>
/// The race's fuel (#50, #9): its length in laps, the lap time and fuel per lap it rests on, the
/// litres to finish with the plan's reserve on top, those litres per stint, and the virtual energy a
/// lap uses where the car has it (from the driver's laps, the game's 0–1 share). Built on the host
/// for every plan; the Race card only renders it. Anything that cannot be worked out is null rather
/// than a guess: a garbage lap count would quietly become a garbage fuel figure.
/// </summary>
public sealed record RaceFuelEstimate(
    int? Laps,
    EstimateFigure? LapTime,
    EstimateFigure? FuelPerLap,
    int ReserveLaps,
    double? TotalLiters,
    double? TankLiters,
    RaceStints? Stints,
    EstimateFigure? EnergyPerLap = null)
{
    /// <summary>
    /// The most laps an estimate is worked out for. Past it the figures it rests on are junk (a
    /// glitched median lap of a second, a plan stored before <see cref="PlanLimits"/>), and the
    /// count would overflow an int before it meant anything.
    /// </summary>
    public const int MaxLaps = 100_000;

    /// <summary>
    /// The most stints an estimate cuts a race into. A real race stops a few dozen times at most; a
    /// longer list only comes from absurd figures, and the estimate is built on every state poll.
    /// </summary>
    public const int MaxStints = 100;

    /// <summary>
    /// Every plan's race fuel, keyed by plan id (<c>state.planFuel</c>). The live car's tank
    /// stands in for a missing recorded one only on the active (armed or tracking) plan: that plan
    /// is the one being driven in the car the game reports, while another plan's car may hold a
    /// different tank. Indexed rather than ToDictionary: a hand-copied plan file sharing an id must
    /// not fail every state poll.
    /// </summary>
    public static Dictionary<string, RaceFuelEstimate> ForPlans(IEnumerable<SessionPlan> plans, IFuelHistorySource history, double? liveTankLiters)
    {
        ArgumentNullException.ThrowIfNull(plans);
        ArgumentNullException.ThrowIfNull(history);
        Dictionary<string, RaceFuelEstimate> fuel = new(StringComparer.Ordinal);
        foreach (SessionPlan plan in plans)
        {
            bool active = plan.Status is PlanStatus.Armed or PlanStatus.Tracking;
            fuel[plan.Id] = For(plan, history.ForRace(new PlanContext(plan.Game, plan.Car, plan.Track)), active ? liveTankLiters : null);
        }

        return fuel;
    }

    /// <summary>
    /// A figure the driver typed into the plan wins; the history fills in where the plan has none
    /// (the dialogs save a figure left at its pre-fill from the laps as null, so it keeps following
    /// new laps). A time-based race is its minutes over the lap time, with the lap that is running when time is
    /// up driven to the end. Stints need the tank: the largest a recorded drive in the car saw, else
    /// <paramref name="liveTankLiters"/>, the tank of the car being driven now (a plan whose car or
    /// track is spelled unlike the history, or a race-laps-only setting with no race yet, still gets
    /// its stints). A lap count past <see cref="MaxLaps"/> or a cut past <see cref="MaxStints"/> is
    /// left out and the reserve is held to what the planner accepts, so no stored plan makes this expensive.
    /// </summary>
    public static RaceFuelEstimate For(SessionPlan plan, FuelHistoryFigures history, double? liveTankLiters = null)
    {
        ArgumentNullException.ThrowIfNull(plan);
        ArgumentNullException.ThrowIfNull(history);

        return Build(
            plan.RaceLengthFormat,
            plan.RaceLengthValue,
            Typed(plan.AvgLapTimeSeconds) ?? FromHistory(history.LapTimeSeconds, history.LapTimeLaps),
            Typed(plan.FuelPerLapLiters) ?? FromHistory(history.FuelPerLapLiters, history.FuelLaps),
            plan.FuelReserveLaps,
            history.TankLiters ?? liveTankLiters,
            new RaceRules(plan.TankLimitLiters, plan.VirtualEnergyPercent),
            FromHistory(history.EnergyPerLap, history.EnergyLaps));
    }

    /// <summary>
    /// The plan dialogs' calculator (<c>POST /api/planner/fuel-estimate</c>), by the same rule as
    /// <see cref="For"/>: a typed figure wins and the history fills a field left empty or at its
    /// pre-fill. Tank, limits and rounding are the plan's.
    /// </summary>
    public static RaceFuelEstimate ForInputs(PlanFuelInputs inputs, FuelHistoryFigures history, double? liveTankLiters = null)
    {
        ArgumentNullException.ThrowIfNull(inputs);
        ArgumentNullException.ThrowIfNull(history);

        return Build(
            inputs.RaceLengthFormat,
            inputs.RaceLengthValue,
            Typed(inputs.AvgLapTimeSeconds) ?? FromHistory(history.LapTimeSeconds, history.LapTimeLaps),
            Typed(inputs.FuelPerLapLiters) ?? FromHistory(history.FuelPerLapLiters, history.FuelLaps),
            inputs.FuelReserveLaps,
            history.TankLiters ?? liveTankLiters,
            new RaceRules(inputs.TankLimitLiters, inputs.VirtualEnergyPercent),
            FromHistory(history.EnergyPerLap, history.EnergyLaps));
    }

    /// <summary>A race's own limits on a stint: a tank limit in litres and the virtual energy share in percent; null where it sets none.</summary>
    private sealed record RaceRules(double? TankLimitLiters, int? VirtualEnergyPercent);

    /// <summary>
    /// The tank a stint runs on: the car's, held to the race's limit, or the limit alone while the
    /// car's tank is not known (the limit is what the car may carry either way).
    /// </summary>
    private static double? StintTank(double? carTank, double? limit)
    {
        double? car = carTank is { } liters && double.IsFinite(liters) && liters > 0 ? liters : null;
        double? cap = limit is { } capped && double.IsFinite(capped) && capped > 0 ? capped : null;
        return (car, cap) switch
        {
            ({ } full, { } held) => Math.Min(full, held),
            _ => car ?? cap,
        };
    }

    private static RaceFuelEstimate Build(
        RaceLengthFormat format,
        double length,
        EstimateFigure? lapTime,
        EstimateFigure? fuelPerLap,
        int reserveLaps,
        double? tank,
        RaceRules rules,
        EstimateFigure? energyPerLap)
    {
        int reserve = Math.Clamp(reserveLaps, 0, SessionPlannerSettings.MaxFuelReserveLaps);
        double? tankLiters = StintTank(tank, rules.TankLimitLiters);
        // The share of a full charge a stint may use, and so how many laps it lasts on energy.
        double energyShare = Math.Clamp(rules.VirtualEnergyPercent ?? 100, 1, 100) / 100.0;
        int? energyLapsPerStint = energyPerLap is { Value: > 0 } perLapEnergy
            // A hair of tolerance: 1 / 0.04 must be 25 laps, not 24.999… rounded down to 24.
            ? (int)Math.Clamp(Math.Floor((energyShare / perLapEnergy.Value) + 1e-9), 1, int.MaxValue)
            : null;

        double? raceLaps = format switch
        {
            RaceLengthFormat.LapBased when length > 0 => Math.Round(length),
            RaceLengthFormat.TimeBased when length > 0 && lapTime is not null => Math.Ceiling(length * 60 / lapTime.Value),
            _ => null,
        };
        int? laps = raceLaps is { } count && count <= MaxLaps ? (int)count : null;

        double? total = laps is { } totalLaps && fuelPerLap is not null ? (totalLaps + reserve) * fuelPerLap.Value : null;
        RaceStints? stints = laps is { } stintRaceLaps && fuelPerLap is not null && (tankLiters is not null || energyLapsPerStint is not null)
            ? CutIntoStints(stintRaceLaps + reserve, fuelPerLap.Value, tankLiters, energyLapsPerStint)
            : null;

        return new RaceFuelEstimate(laps, lapTime, fuelPerLap, reserve, total, tankLiters, stints, energyPerLap);
    }

    /// <summary>
    /// The last lap of the stint the lap after <paramref name="lapsCompleted"/> falls in, with the
    /// stints laid over the race's laps exactly as the pit wall's stint tile lays them
    /// (<c>planStints</c> in <c>app/desktop/src/pitwall/fuel.ts</c>): the reserve rides in the last
    /// stint, so when it costs a stop of its own the stint before ends early enough to leave that one
    /// a lap. Null without the race's laps or stints, or past the race's last lap.
    /// </summary>
    public int? StintEndLap(int lapsCompleted)
    {
        if (this.Laps is not { } laps || laps <= 0 || this.Stints is not { } stints)
        {
            return null;
        }

        int count = Math.Min(stints.Liters.Count, laps);
        long current = (long)lapsCompleted + 1;
        long first = 1;
        for (int number = 1; number <= count; number++)
        {
            long last = number == count ? laps : Math.Min(first + stints.LapsPerStint - 1, laps - (count - number));
            if (first <= current && current <= last)
            {
                return (int)last;
            }

            first = last + 1;
        }

        return null;
    }

    private static EstimateFigure? FromHistory(double? value, int laps) =>
        value is { } median ? new EstimateFigure(median, EstimateSource.History, laps) : null;

    /// <summary>
    /// The figure the driver typed, or null when there is none to win over the history: nothing
    /// typed, or 0 and below, which plans stored before <see cref="PlanLimits"/> kept for "not typed".
    /// The one rule for every consumer of a plan's lap time and fuel per lap, the wheel's targets included.
    /// </summary>
    public static double? TypedValue(double? value) => value is { } typed && typed > 0 ? typed : null;

    private static EstimateFigure? Typed(double? value) =>
        TypedValue(value) is { } typed ? new EstimateFigure(typed, EstimateSource.Plan, 0) : null;

    /// <summary>
    /// The race cut where the tank or the energy share runs out first (either may be unknown, not
    /// both). Null past <see cref="MaxStints"/>: a list that long only describes figures that are wrong.
    /// </summary>
    private static RaceStints? CutIntoStints(int fuelLaps, double perLap, double? tank, int? energyLaps)
    {
        // A tank that cannot hold a whole lap still runs a lap per stop rather than none.
        int? fuelLapsPerStint = tank is { } full ? (int)Math.Clamp(Math.Floor(full / perLap), 1, int.MaxValue) : null;
        (int perStint, StintLimit limit) = (fuelLapsPerStint, energyLaps) switch
        {
            ({ } onFuel, { } onEnergy) when onEnergy < onFuel => (onEnergy, StintLimit.Energy),
            ({ } onFuel, _) => (onFuel, StintLimit.Fuel),
            (null, { } onEnergy) => (onEnergy, StintLimit.Energy),
            _ => (int.MaxValue, StintLimit.Fuel),
        };
        if (Math.Ceiling(fuelLaps / (double)perStint) > MaxStints)
        {
            return null;
        }

        List<double> liters = [];
        for (int left = fuelLaps; left > 0; left -= perStint)
        {
            liters.Add(Math.Min(perStint, left) * perLap);
        }

        return new RaceStints(perStint, liters, limit);
    }
}
