namespace Sprint.Desktop.Api.Telemetry;

public sealed record TelemetryFrame
{
    public DateTimeOffset Timestamp { get; init; } = DateTimeOffset.UtcNow;
    public SessionInfo Session { get; init; } = new();
    public CarState Car { get; init; } = new();
    public IReadOnlyList<TireState> Tires { get; init; } =
    [
        new() { Position = TirePosition.FrontLeft },
        new() { Position = TirePosition.FrontRight },
        new() { Position = TirePosition.RearLeft },
        new() { Position = TirePosition.RearRight }
    ];
    public LapState Lap { get; init; } = new();
    public RaceFlags Flags { get; init; } = new();
    public ElectronicsState Electronics { get; init; } = new();
    public RaceState Race { get; init; } = new();
    public EnergyState Energy { get; init; } = new();
    public PenaltiesState Penalties { get; init; } = new();
    public SessionConditions Conditions { get; init; } = new();

    /// <summary>The car's bodywork and impact state; null when the game does not report it or the driver is not in the car.</summary>
    public DamageState? Damage { get; init; }

    /// <summary>
    /// Every car in the session, the player's included, as the game last scored them; null when
    /// the game does not report other cars. Scoring updates far less often than telemetry (LMU:
    /// ~5 Hz against ~60 Hz), so a source hands out the same list until scoring changes, and a
    /// recording stores it only when it did.
    /// </summary>
    public IReadOnlyList<FieldCar>? Field { get; init; }
}

/// <summary>
/// One car in the session as scoring reports it: enough for a timing table and a track map.
/// Flat on purpose, so two snapshots compare by value.
/// </summary>
public sealed record FieldCar
{
    /// <summary>The game's slot id. Unique within a snapshot; a server can reuse it after someone leaves.</summary>
    public int Id { get; init; }
    public string Driver { get; init; } = "";

    /// <summary>The entry as the game names it (team, livery, number) — <see cref="SessionInfo.Car"/> for the player.</summary>
    public string Car { get; init; } = "";

    /// <summary>The class as the game states it, in <see cref="SessionInfo.CarClass"/>'s spelling.</summary>
    public string CarClass { get; init; } = "";
    public bool IsPlayer { get; init; }

    /// <summary>1-based overall position; 0 when unknown.</summary>
    public int Place { get; init; }

    /// <summary>1-based position within <see cref="CarClass"/>, ranked from <see cref="Place"/>; 0 when unknown.</summary>
    public int ClassPlace { get; init; }
    public int LapsCompleted { get; init; }

    /// <summary>Distance around the lap in metres; against <see cref="SessionInfo.TrackLengthMeters"/> it is the lap fraction.</summary>
    public double LapDistanceMeters { get; init; }

    /// <summary>The sector the car is in, 1–3; 0 when unknown.</summary>
    public int Sector { get; init; }
    public double? BestLapTime { get; init; }
    public double? LastLapTime { get; init; }

    /// <summary>Sector durations of the last lap; all null unless the lap's marks were credible.</summary>
    public double? LastLapSector1 { get; init; }
    public double? LastLapSector2 { get; init; }
    public double? LastLapSector3 { get; init; }

    /// <summary>Sector durations of the lap being driven, each null until that sector is done.</summary>
    public double? CurrentLapSector1 { get; init; }
    public double? CurrentLapSector2 { get; init; }

    /// <summary>Seconds and whole laps behind the overall leader.</summary>
    public double GapToLeader { get; init; }
    public int LapsToLeader { get; init; }

    /// <summary>Seconds and whole laps behind the car one place ahead.</summary>
    public double GapToNext { get; init; }
    public int LapsToNext { get; init; }
    public bool InPitLane { get; init; }
    public bool InGarage { get; init; }
    public PitState PitState { get; init; }
    public int PitStops { get; init; }
    public FinishStatus FinishStatus { get; init; }

    /// <summary>Penalties the car still has to serve (a count: the game does not say which kind).</summary>
    public int Penalties { get; init; }

    /// <summary>The car is being shown the blue flag: a faster car is about to lap it.</summary>
    public bool BlueFlag { get; init; }

    /// <summary>The front tyre compound as the game names it (e.g. "Medium"); null when the game does not say for this car.</summary>
    public string? Compound { get; init; }

    /// <summary>World position in metres, in <see cref="CarPose"/>'s convention (right-handed, +Y up), seen from above.</summary>
    public float PositionX { get; init; }
    public float PositionZ { get; init; }

    /// <summary>
    /// Seconds between this car and the player's on the road (negative: ahead), timed from where
    /// each car was when (GapTracker); null for the player's own car and while too little history
    /// is known. The telemetry engine fills it; a game source leaves it null.
    /// </summary>
    public double? RelativeGapSeconds { get; init; }
}

/// <summary>Where a car is in a pit stop.</summary>
public enum PitState
{
    None,
    Requested,
    Entering,
    Stopped,
    Exiting
}

public enum FinishStatus
{
    None,
    Finished,
    Dnf,
    Disqualified
}

/// <summary>
/// The conditions a session is being run under. Every value is nullable because no game
/// reports all of them: null means "this game did not say", never a default. Recorded with
/// each lap so filtering history by conditions becomes possible later without re-driving
/// anything.
/// </summary>
public sealed record SessionConditions
{
    /// <summary>Average wetness of the racing line, 0–1. Null when the game does not report it.</summary>
    public double? PathWetness { get; init; }

    /// <summary>
    /// Track grip as the game grades it. A game-defined level, not a physical coefficient,
    /// so it is only comparable against itself.
    /// </summary>
    public double? TrackGripLevel { get; init; }

    /// <summary>Fuel usage multiplier, where the game exposes one.</summary>
    public double? FuelMultiplier { get; init; }

    /// <summary>Tyre wear multiplier, where the game exposes one.</summary>
    public double? TireMultiplier { get; init; }

    /// <summary>Whether the session forces a fixed setup.</summary>
    public bool? FixedSetup { get; init; }

    /// <summary>Air temperature, °C.</summary>
    public double? AirTemperatureCelsius { get; init; }

    /// <summary>Track surface temperature, °C.</summary>
    public double? TrackTemperatureCelsius { get; init; }

    /// <summary>How hard it is raining, 0–1.</summary>
    public double? Raining { get; init; }
}

/// <summary>
/// What has happened to the car's body. Read beside the tyres' own <see cref="TireState.Flat"/>
/// and <see cref="TireState.Detached"/>, which cover the wheels.
/// </summary>
public sealed record DamageState
{
    /// <summary>
    /// Dent severity at eight places around the car, 0 none, 1 some, 2 more, in the game's order
    /// (LMU mDentSeverity). Always eight entries.
    /// </summary>
    public IReadOnlyList<int> Dents { get; init; } = [0, 0, 0, 0, 0, 0, 0, 0];

    /// <summary>Session time of the last impact, seconds; null before the first one.</summary>
    public double? LastImpactSessionTime { get; init; }

    /// <summary>How hard the last impact was, as the game measures it.</summary>
    public double LastImpactMagnitude { get; init; }

    /// <summary>Whether the game shows the overheating warning.</summary>
    public bool Overheating { get; init; }

    /// <summary>Whether any part other than a wheel has come off.</summary>
    public bool DetachedParts { get; init; }
}

public sealed record SessionInfo
{
    public string Game { get; init; } = "";
    public string Track { get; init; } = "";

    /// <summary>
    /// Length of the track layout in metres, or null when unknown. Recorded beside a lap's
    /// context as a cross-check between writers — a live lap distance and an imported track
    /// length should agree about which layout was driven.
    /// </summary>
    public double? TrackLengthMeters { get; init; }
    public string Car { get; init; } = "";

    /// <summary>
    /// The car's class as the game states it (e.g. "Hypercar"), empty when unknown. Kept
    /// beside <see cref="Car"/> so history can record class as metadata without making it
    /// part of a context key.
    /// </summary>
    public string CarClass { get; init; } = "";

    /// <summary>
    /// The car's model as the game names it (e.g. "Oreca 07"), empty when unknown.
    /// <see cref="Car"/> can name an entry — a livery with a team and a number — so this is
    /// what says which car it actually is.
    /// </summary>
    public string CarType { get; init; } = "";

    /// <summary>
    /// The championship the car is entered in, as the game names it (e.g. "WEC 2026",
    /// "ELMS 2025"), empty when unknown.
    /// </summary>
    public string CarChampionship { get; init; } = "";
    public SessionType SessionType { get; init; } = SessionType.Unknown;

    /// <summary>Seconds elapsed in the current session.</summary>
    public double SessionTime { get; init; }

    /// <summary>
    /// Total length of a timed session in seconds, or null when the game does not report
    /// one (a lap-based session) or reports an implausible value. Null means unknown — a
    /// planner must ask rather than commit a number nobody can vouch for.
    /// </summary>
    public double? TotalSessionTime { get; init; }

    /// <summary>
    /// Seconds left in a timed session, or null when the session has no known length. Only
    /// meaningful alongside <see cref="TotalSessionTime"/>: without a total there is
    /// nothing for a remainder to be a remainder of.
    /// </summary>
    public double? SessionTimeRemaining { get; init; }
    public double BestLapTime { get; init; }
    /// <summary>The session's lap limit, or 0 when it has none (a timed or open session).</summary>
    public int MaxLaps { get; init; }
    public bool InCar { get; init; }

    /// <summary>Where the session stands: before the start, green, under a full course yellow, stopped, over.</summary>
    public SessionPhase Phase { get; init; }
}

/// <summary>
/// The session's state for the whole field. A full course yellow and a safety car are one phase:
/// the game does not tell them apart.
/// </summary>
public enum SessionPhase
{
    Unknown,
    BeforeStart,
    Formation,
    Countdown,
    Green,
    FullCourseYellow,
    Stopped,
    Over
}

public enum SessionType
{
    Practice,
    Qualify,
    Race,
    Warmup,
    Unknown
}

public sealed record CarState
{
    public float SpeedMetersPerSecond { get; init; }
    public int Gear { get; init; }
    public float Rpm { get; init; }
    public float MaxRpm { get; init; }

    /// <summary>Engine water temperature, °C. Null when the game does not say.</summary>
    public float? WaterTempCelsius { get; init; }

    /// <summary>Engine oil temperature, °C. Null when the game does not say.</summary>
    public float? OilTempCelsius { get; init; }

    /// <summary>Driver throttle position before traction control or other vehicle-side filtering.</summary>
    public float Throttle { get; init; }

    /// <summary>Driver brake position before ABS or other vehicle-side filtering.</summary>
    public float Brake { get; init; }

    /// <summary>Driver clutch position before vehicle-side filtering.</summary>
    public float Clutch { get; init; }

    /// <summary>Driver steering position before steering assists or vehicle-side filtering.</summary>
    public float Steering { get; init; }

    /// <summary>
    /// The throttle the car actually got, 0–1: <see cref="Throttle"/> after traction control,
    /// rev and speed limiting. Null when the game does not say.
    /// </summary>
    public float? ThrottleApplied { get; init; }

    /// <summary>
    /// The brake the car actually got, 0–1: <see cref="Brake"/> after ABS. Null when the game
    /// does not say.
    /// </summary>
    public float? BrakeApplied { get; init; }
    public float FuelLiters { get; init; }
    public float FuelPerLapLiters { get; init; }

    /// <summary>How much fuel the tank holds, litres. Null when the game does not say.</summary>
    public float? FuelCapacityLiters { get; init; }

    // Fuel used per lap, measured from the tank by the telemetry engine (LapUsageTracker); a game
    // source leaves them null. FuelPerLapLiters stays the game adapter's last-five-laps average.

    /// <summary>Fuel the last completed lap used, litres; null until a whole lap was seen without a refuel.</summary>
    public float? FuelLastLapLiters { get; init; }

    /// <summary>Fuel used so far on the lap being driven, litres; null until the lap's start was seen.</summary>
    public float? FuelThisLapLiters { get; init; }

    /// <summary>
    /// Fuel used per lap over this stint (since the last stop), counting only laps with no pit
    /// lane and no yellow, safety car or full course yellow, litres; null until there is one.
    /// </summary>
    public float? FuelStintPerLapLiters { get; init; }

    /// <summary>
    /// The fuel per lap to plan the rest of a race with, litres: this session's clean laps weighed
    /// with the median Sprint's lap history holds for this car and track, which counts as up to
    /// five laps so the day's own laps soon lead. Null until either has a figure.
    /// </summary>
    public float? FuelPerLapEstimateLiters { get; init; }
    /// <summary>World position in the game's own frame, for track maps. <see cref="Pose"/> is the frame-neutral one.</summary>
    public float PositionX { get; init; }
    public float PositionY { get; init; }
    public float PositionZ { get; init; }
    public float BrakeBiasRear { get; init; }

    /// <summary>
    /// Whether the car stands in its own garage stall, the only place its setup can be changed.
    /// Null when the game does not say.
    /// </summary>
    public bool? InGarage { get; init; }

    /// <summary>Whether the car is between pit entry and pit exit. Null when the game does not say.</summary>
    public bool? InPitLane { get; init; }

    /// <summary>Where the car is in a pit stop. Null when the game does not say.</summary>
    public PitState? PitState { get; init; }

    /// <summary>Whether the pit speed limiter is switched on. Null when the game does not say.</summary>
    public bool? PitLimiter { get; init; }

    /// <summary>Where the car is and how it is moving. Null when the game does not say.</summary>
    public CarPose? Pose { get; init; }

    /// <summary>Engine torque including any hybrid torque added to it, Nm (negative on the overrun). Null when the game does not say.</summary>
    public float? EngineTorqueNewtonMeters { get; init; }

    /// <summary>
    /// Turbo boost pressure, as the game reports it: LMU states no unit, so this is its raw number.
    /// Null when the car reports none (no turbo) or the game does not say.
    /// </summary>
    public float? TurboBoostPressure { get; init; }

    /// <summary>Whether the headlights are on. Null when the game does not say.</summary>
    public bool? Headlights { get; init; }

    /// <summary>
    /// The wiper setting as the game numbers it, 0 presumably off (LMU does not document the
    /// values). Null when the game does not say.
    /// </summary>
    public byte? WiperState { get; init; }
}

/// <summary>
/// The car's rigid-body state in one convention every consumer shares, whatever the game uses:
/// right-handed, +Y up; the body frame is +X right, +Y up, -Z forward (as OpenXR), and
/// <see cref="Orientation"/> rotates body vectors into world vectors. A game adapter converts
/// into this at the edge, so no consumer ever learns a game's axes.
/// </summary>
public sealed record CarPose
{
    /// <summary>World position in metres. Double, because a track spans kilometres from its origin.</summary>
    public double PositionX { get; init; }
    public double PositionY { get; init; }
    public double PositionZ { get; init; }

    /// <summary>Unit quaternion, body to world.</summary>
    public float OrientationX { get; init; }
    public float OrientationY { get; init; }
    public float OrientationZ { get; init; }
    public float OrientationW { get; init; } = 1;

    /// <summary>Velocity in the body frame, m/s.</summary>
    public float VelocityX { get; init; }
    public float VelocityY { get; init; }
    public float VelocityZ { get; init; }

    /// <summary>Angular velocity in the body frame, rad/s.</summary>
    public float AngularVelocityX { get; init; }
    public float AngularVelocityY { get; init; }
    public float AngularVelocityZ { get; init; }
}

public enum TirePosition
{
    FrontLeft,
    FrontRight,
    RearLeft,
    RearRight
}

public sealed record TireState
{
    public TirePosition Position { get; init; }
    public float TempInnerCelsius { get; init; }
    public float TempMiddleCelsius { get; init; }
    public float TempOuterCelsius { get; init; }
    public float TempSurfaceCelsius { get; init; }
    public float TempCoreCelsius { get; init; }
    public float PressureKPa { get; init; }
    public float WearPercent { get; init; }
    public string Compound { get; init; } = "";

    // The wheel corner around the tyre: what slip, lockups, offs and damage are read from.
    // 0 (or Unknown) means the game reported nothing, as for every other tyre channel.

    /// <summary>Wheel speed, rad/s. Near 0 while the car still moves is a lockup.</summary>
    public float RotationRadiansPerSecond { get; init; }

    /// <summary>
    /// How fast the contact patch slides along the tyre, m/s, against the road. Large under
    /// braking is a lockup, large under throttle is wheelspin; no tyre radius needed.
    /// </summary>
    public float LongitudinalPatchVelocity { get; init; }

    /// <summary>How fast the contact patch slides sideways, m/s: the slide in a corner.</summary>
    public float LateralPatchVelocity { get; init; }

    /// <summary>The road's speed under the contact patch along the tyre, m/s. Slip ratio is patch over ground velocity.</summary>
    public float LongitudinalGroundVelocity { get; init; }

    /// <summary>The road's speed under the contact patch across the tyre, m/s. Slip angle comes from it with the longitudinal one.</summary>
    public float LateralGroundVelocity { get; init; }

    /// <summary>The game's estimate of what fraction of the contact patch is sliding, 0–1.</summary>
    public float PatchSlidingFraction { get; init; }

    /// <summary>Vertical load on the tyre, N.</summary>
    public float LoadNewtons { get; init; }

    public float LateralForceNewtons { get; init; }

    public float LongitudinalForceNewtons { get; init; }

    /// <summary>Radians; positive leans the top of the wheel outward.</summary>
    public float CamberRadians { get; init; }

    /// <summary>Unloaded tyre radius, metres (the game reports whole centimetres).</summary>
    public float RadiusMeters { get; init; }

    public float BrakeTempCelsius { get; init; }

    /// <summary>The compound's ideal temperature, °C; 0 when the game does not say.</summary>
    public float OptimalTempCelsius { get; init; }

    // Measured over the last completed lap by the telemetry engine (LapUsageTracker); a game source
    // leaves them null, and so does a lap not seen whole.

    /// <summary>Wear the last lap took off the tyre, percentage points of <see cref="WearPercent"/>.</summary>
    public float? WearLastLapPercent { get; init; }

    /// <summary>The tread temperature (<see cref="TempSurfaceCelsius"/>) averaged over the last lap, °C.</summary>
    public float? AverageTempLastLapCelsius { get; init; }

    public float SuspensionDeflectionMeters { get; init; }

    public float RideHeightMeters { get; init; }

    /// <summary>
    /// What the tyre is on: grass or gravel marks an off, a rumble strip a kerb. LMU reports
    /// Dry also when it has no reading, so read it beside a non-zero load.
    /// </summary>
    public TireSurface Surface { get; init; } = TireSurface.Unknown;

    public bool Flat { get; init; }

    public bool Detached { get; init; }
}

public enum TireSurface
{
    Unknown,
    Dry,
    Wet,
    Grass,
    Dirt,
    Gravel,
    RumbleStrip,
    Special
}

public sealed record LapState
{
    public int CurrentLap { get; init; }
    public double CurrentLapTime { get; init; }
    public double LastLapTime { get; init; }
    public double BestLapTime { get; init; }
    public double TargetLapTime { get; init; }
    public double Delta { get; init; }
    public int Sector { get; init; }

    /// <summary>
    /// Durations of the last completed lap's sectors in seconds, in order. Empty when the
    /// game has not reported credible marks yet (an out lap, or a build that does not fill
    /// them). Durations, not the cumulative marks sims usually publish.
    /// </summary>
    public IReadOnlyList<double> LastLapSectorsSeconds { get; init; } = [];

    /// <summary>Durations of the sectors of the lap being driven that are done so far, in order (none to two).</summary>
    public IReadOnlyList<double> CurrentLapSectorsSeconds { get; init; } = [];

    // The session's best time in each sector, as three entries (null for a sector nobody has a
    // time in yet), or empty when nothing is known. The telemetry engine fills them from the
    // scored field (SectorBestsTracker); a game source leaves them empty.

    /// <summary>The player's own best in each sector this session.</summary>
    public IReadOnlyList<double?> PersonalBestSectorsSeconds { get; init; } = [];

    /// <summary>Anyone's best in each sector this session.</summary>
    public IReadOnlyList<double?> SessionBestSectorsSeconds { get; init; } = [];

    /// <summary>The best in each sector this session among the player's class.</summary>
    public IReadOnlyList<double?> ClassBestSectorsSeconds { get; init; } = [];

    /// <summary>The fastest lap anyone has set this session, seconds; null when none yet.</summary>
    public double? SessionBestLapTime { get; init; }

    /// <summary>The fastest lap this session among the player's class, seconds; null when none yet.</summary>
    public double? ClassBestLapTime { get; init; }

    /// <summary>Whether the lap being driven still counts: false once the game has invalidated it.</summary>
    public bool IsValid { get; init; } = true;

    /// <summary>
    /// Whether the last completed lap counted: <see cref="IsValid"/> as it stood just before the
    /// line. True until a lap has been completed. A lap that crossed the line under review reads
    /// false until the review ends, and true then if the game forgave it.
    /// </summary>
    public bool LastLapValid { get; init; } = true;

    /// <summary>
    /// The game is still judging whether a moment costs the lap (LMU reviews a track-limits breach
    /// for a few seconds and often forgives it). <see cref="IsValid"/> is false meanwhile; the lap
    /// is lost only once the review ends with it still false. False where the game has no review.
    /// A review still running at the line goes on into the next lap, which LMU holds uncounted
    /// until it decides: its verdict is the finished lap's too, so whatever files a lap that crossed
    /// the line under review waits for the review to end and takes <see cref="LastLapValid"/>.
    /// </summary>
    public bool IsUnderReview { get; init; }

    /// <summary>
    /// The lap began in the pit lane or the garage, so nothing on it can be timed against a target:
    /// <see cref="Delta"/> stays 0 until the first timed lap. Set by the telemetry engine's delta
    /// tracker, not by the game.
    /// </summary>
    public bool IsOutLap { get; init; }

    public float TrackPosition { get; init; }

    // From the player's own laps, by the telemetry engine (LapPaceTracker, PitLossTracker); a game
    // source leaves them null.

    /// <summary>The average of the player's last five valid laps this session, seconds; null until five.</summary>
    public double? LastFiveLapsAverage { get; init; }

    /// <summary>The average of the player's last ten valid laps this session, seconds; null until ten.</summary>
    public double? LastTenLapsAverage { get; init; }

    /// <summary>
    /// The player's fastest valid lap ever at this track in this car: Sprint's lap history and
    /// this session's laps. Null when there is none.
    /// </summary>
    public double? AllTimeBestLapTime { get; init; }

    /// <summary>
    /// What a pit stop costs, seconds: the time lost driving through the lane plus the time stood
    /// in the box, as the race engineer's pit wall measures it from the stops seen this session.
    /// Until both are measured, the track's typical loss for the player's class; null when there is
    /// neither.
    /// </summary>
    public double? PitLossSeconds { get; init; }

    /// <summary>
    /// The fastest the car went on the last completed lap, metres per second, by the telemetry
    /// engine (LapUsageTracker); null until a lap was seen from the line. A game source leaves it null.
    /// </summary>
    public float? LastLapTopSpeedMetersPerSecond { get; init; }
}

public sealed record RaceFlags
{
    public bool Yellow { get; init; }
    public bool DoubleYellow { get; init; }
    public bool Red { get; init; }
    public bool SafetyCar { get; init; }
    public bool VirtualSafetyCar { get; init; }
    public bool Checkered { get; init; }

    /// <summary>A local yellow somewhere in sector 1, 2 or 3; the game says which sector, not where in it.</summary>
    public bool Sector1Yellow { get; init; }
    public bool Sector2Yellow { get; init; }
    public bool Sector3Yellow { get; init; }
}

/// <summary>
/// The car's driver aids and the settings the driver can change from the cockpit. Each setting
/// pairs with a maximum; a maximum of 0 means the car does not offer it.
/// </summary>
public sealed record ElectronicsState
{
    public bool TractionControlActive { get; init; }

    /// <summary>Whether ABS is working right now.</summary>
    public bool AbsActive { get; init; }
    public byte TractionControl { get; init; }
    public byte TractionControlMax { get; init; }

    /// <summary>Traction control slip.</summary>
    public byte TractionControlSlip { get; init; }
    public byte TractionControlSlipMax { get; init; }

    /// <summary>Traction control power cut.</summary>
    public byte TractionControlCut { get; init; }
    public byte TractionControlCutMax { get; init; }
    public byte Abs { get; init; }
    public byte AbsMax { get; init; }
    public byte MotorMap { get; init; }
    public byte MotorMapMax { get; init; }

    /// <summary>Brake migration.</summary>
    public byte Migration { get; init; }
    public byte MigrationMax { get; init; }
    public byte FrontAntiRollBar { get; init; }
    public byte FrontAntiRollBarMax { get; init; }
    public byte RearAntiRollBar { get; init; }
    public byte RearAntiRollBarMax { get; init; }
    public bool DrsActive { get; init; }
}

public sealed record RaceState
{
    public byte Position { get; init; }
    public byte TotalPositions { get; init; }

    // Gaps in seconds, all positive. The telemetry engine times them from where each car was when
    // (GapTracker), so two cars that brake together keep their gap; until it has enough history it
    // falls back to the game's figure.

    /// <summary>To the nearest car ahead on the road, whatever its place; 0 when unknown.</summary>
    public float GapAhead { get; init; }

    /// <summary>To the nearest car behind on the road, whatever its place; 0 when unknown.</summary>
    public float GapBehind { get; init; }

    /// <summary>To the car one place ahead in the player's class; null when there is none or it is unknown.</summary>
    public float? ClassGapAhead { get; init; }

    /// <summary>To the car one place behind in the player's class; null when there is none or it is unknown.</summary>
    public float? ClassGapBehind { get; init; }

    /// <summary>To the car one place ahead overall; null when there is none or it is unknown.</summary>
    public float? PositionGapAhead { get; init; }

    /// <summary>To the car one place behind overall; null when there is none or it is unknown.</summary>
    public float? PositionGapBehind { get; init; }

    /// <summary>To the overall leader; null when the player leads or it is unknown.</summary>
    public float? GapToLeader { get; init; }

    /// <summary>To the leader of the player's class; null when the player leads it or it is unknown.</summary>
    public float? GapToClassLeader { get; init; }

    // The spotter: the nearest car alongside on each side, as how far ahead of the player it is,
    // metres (negative: behind); null when nobody is alongside. The telemetry engine fills them
    // from the scored field (Spotter); a game source leaves them null.
    public float? CarLeftMeters { get; init; }
    public float? CarRightMeters { get; init; }
}

public sealed record EnergyState
{
    public float VirtualEnergy { get; init; }
    public float VirtualEnergyPerLap { get; init; }
    public float StateOfCharge { get; init; }

    /// <summary>Power the hybrid motor recovers, kW.</summary>
    public float RegenPower { get; init; }

    /// <summary>Power the hybrid motor delivers, kW; 0 unless it is propelling the car.</summary>
    public float DeployPower { get; init; }

    /// <summary>What the hybrid motor is doing; <see cref="ElectricMotorState.Unavailable"/> for a car without one.</summary>
    public ElectricMotorState MotorState { get; init; }

    /// <summary>The hybrid motor's temperature, °C. Null when the car has none or the game does not say.</summary>
    public float? MotorTempCelsius { get; init; }

    /// <summary>The hybrid motor's cooling water, °C. Null when the car has no cooler or the game does not say.</summary>
    public float? MotorWaterTempCelsius { get; init; }

    /// <summary>
    /// The game's lift-and-coast cue, 0–255: it counts up towards the point to lift. 0 when the
    /// game gives no cue.
    /// </summary>
    public byte LiftAndCoastProgress { get; init; }

    // Measured from the virtual energy reading by the telemetry engine (LapUsageTracker), in its
    // unit; a game source leaves them null. VirtualEnergyPerLap stays the adapter's five-lap average.

    /// <summary>Virtual energy the last completed lap used; null until a whole lap was seen without a refill.</summary>
    public float? VirtualEnergyLastLap { get; init; }

    /// <summary>Virtual energy used per lap over this stint, clean laps only (as <see cref="CarState.FuelStintPerLapLiters"/>).</summary>
    public float? VirtualEnergyStintPerLap { get; init; }
}

/// <summary>What a car's hybrid motor is doing.</summary>
public enum ElectricMotorState
{
    Unavailable,
    Inactive,
    Propulsion,
    Regeneration
}

public sealed record PenaltiesState
{
    public short Incidents { get; init; }
    public byte TrackLimitSteps { get; init; }

    /// <summary>The track-limit steps that earn a penalty; 0 when unknown or the session gives none.</summary>
    public byte TrackLimitStepsPerPenalty { get; init; }
    public short PitStops { get; init; }

    /// <summary>The pit stops the game's own strategy plans for the race; 0 when none are planned or the game does not say.</summary>
    public byte ScheduledPitStops { get; init; }
}
