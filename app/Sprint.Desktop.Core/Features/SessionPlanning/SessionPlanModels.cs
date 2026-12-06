using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sprint.Desktop.Features.SessionPlanning;

// Session Planner data model (#99). These are Sprint-owned, game-agnostic records:
// nothing here references Sprint.Games or any game-native structure. They are
// mutable, JSON-friendly aggregates (matching the desktop's other persisted models
// such as DashLayout) so a local JSON store can round-trip them today and a future
// RemoteStore can write the same shapes without a frontend contract change.

/// <summary>Lifecycle status of a <see cref="SessionPlan"/>.</summary>
public enum PlanStatus
{
    /// <summary>Created but not yet claiming the single active tracking slot.</summary>
    Draft,

    /// <summary>Holding the active slot, waiting for telemetry (auto-start) or a manual start.</summary>
    Armed,

    /// <summary>Actively tracking a live segment.</summary>
    Tracking,

    /// <summary>Tracking finished; retained in local history.</summary>
    Completed,

    /// <summary>Abandoned before completion; retained in local history.</summary>
    Abandoned,
}

/// <summary>Which part of a race weekend a segment covers.</summary>
public enum SegmentKind
{
    Qualifying,
    Race,
}

/// <summary>
/// Which creation flow produced a plan. Persisted rather than derived: a Quick plan's
/// inputs carry lower confidence by construction, and that has to stay visible after the
/// modal closes.
/// </summary>
public enum PlanMode
{
    /// <summary>
    /// The full sheet. First so plan files written before modes existed — which have no
    /// mode key at all — keep their original meaning instead of reading as quick ones.
    /// </summary>
    Planned,

    /// <summary>The minute before joining a server: detected context, gaps only.</summary>
    Quick,
}

/// <summary>
/// What kind of race a plan is for, as Le Mans Ultimate's schedule sorts them: a daily race
/// (15–60 minutes, planned in seconds), the weekly race, a special event (hours, a team, many
/// stints), or any other race. Picked first in the New plan dialog, which then offers the race
/// lengths that kind runs. Null on plans made before kinds existed.
/// </summary>
public enum PlanKind
{
    Daily,
    Weekly,
    Special,
    Custom,
}

/// <summary>How a race's length is expressed.</summary>
public enum RaceLengthFormat
{
    Unknown,
    TimeBased,
    LapBased,
}

/// <summary>Where a segment's boundary/identity came from.</summary>
public enum SegmentSource
{
    Planned,
    Manual,
    Detected,
}

/// <summary>Confidence in a detected value (used by auto-detection, #102).</summary>
public enum DetectionConfidence
{
    None,
    Low,
    Medium,
    High,
}

/// <summary>
/// The aggregate root: one planned/tracked session (race weekend). Older plans stay
/// in local history; at most one is <see cref="PlanStatus.Armed"/> or
/// <see cref="PlanStatus.Tracking"/> at a time (the single active slot).
/// </summary>
public sealed class SessionPlan
{
    /// <summary>Globally unique id (stable across a future sync boundary).</summary>
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("game")]
    public string Game { get; set; } = "";

    [JsonPropertyName("car")]
    public string Car { get; set; } = "";

    [JsonPropertyName("track")]
    public string Track { get; set; } = "";

    [JsonPropertyName("status")]
    public PlanStatus Status { get; set; } = PlanStatus.Draft;

    /// <summary>Which creation flow produced this plan. Absent in pre-mode files → Planned.</summary>
    [JsonPropertyName("mode")]
    public PlanMode Mode { get; set; } = PlanMode.Planned;

    /// <summary>What kind of race this is for; null on plans made before kinds existed.</summary>
    [JsonPropertyName("kind")]
    public PlanKind? Kind { get; set; }

    [JsonPropertyName("qualifyingIncluded")]
    public bool QualifyingIncluded { get; set; } = true;

    [JsonPropertyName("raceLengthFormat")]
    public RaceLengthFormat RaceLengthFormat { get; set; } = RaceLengthFormat.Unknown;

    /// <summary>Minutes for a time-based race, or lap count for a lap-based race.</summary>
    [JsonPropertyName("raceLengthValue")]
    public double RaceLengthValue { get; set; }

    /// <summary>Fuel reserve, in whole laps, added on top of the estimate (default +1 lap, #103).</summary>
    [JsonPropertyName("fuelReserveLaps")]
    public int FuelReserveLaps { get; set; } = 1;

    /// <summary>Manual average lap time in seconds, supplied when no fuel history exists
    /// for this context. Null once #50 can derive it from history.</summary>
    [JsonPropertyName("avgLapTimeSeconds")]
    public double? AvgLapTimeSeconds { get; set; }

    /// <summary>Manual expected fuel use per lap in litres, supplied when no fuel history
    /// exists for this context. Null once #50 can derive it from history.</summary>
    [JsonPropertyName("fuelPerLapLiters")]
    public double? FuelPerLapLiters { get; set; }

    /// <summary>
    /// The race's tank limit in litres ("70 L tank" in an ELMS daily), or null when the race lets the
    /// car fill its own tank. Stints are cut at the smaller of it and the car's tank (<see cref="RaceFuelEstimate"/>).
    /// </summary>
    [JsonPropertyName("tankLimitLiters")]
    public double? TankLimitLiters { get; set; }

    /// <summary>
    /// The share of virtual energy the race allows a stint, in percent ("75 % VE"), or null for the
    /// full 100 %. Cuts a stint short where the car's energy runs out before its fuel.
    /// </summary>
    [JsonPropertyName("virtualEnergyPercent")]
    public int? VirtualEnergyPercent { get; set; }

    /// <summary>References to selected setups (opaque ids), if any.</summary>
    [JsonPropertyName("setupReferences")]
    public List<string> SetupReferences { get; set; } = [];

    [JsonPropertyName("notes")]
    public string Notes { get; set; } = "";

    [JsonPropertyName("createdAt")]
    public DateTimeOffset CreatedAt { get; set; }

    [JsonPropertyName("startedAt")]
    public DateTimeOffset? StartedAt { get; set; }

    [JsonPropertyName("endedAt")]
    public DateTimeOffset? EndedAt { get; set; }

    [JsonPropertyName("segments")]
    public List<PlanSegment> Segments { get; set; } = [];

    /// <summary>
    /// What the driver is aiming at, one set per <see cref="SegmentKind"/> (#186). On the plan
    /// rather than on a <see cref="PlanSegment"/> because targets are chosen before anything
    /// starts, while a segment holds actuals and does not exist yet. A list keyed by an
    /// explicit <see cref="PlanTargets.Kind"/> rather than a dictionary, so the on-disk shape
    /// matches the rest of this model and cannot depend on enum key serialisation.
    /// </summary>
    [JsonPropertyName("targets")]
    public List<PlanTargets> Targets { get; set; } = [];

    [JsonPropertyName("warnings")]
    public List<PlanWarning> Warnings { get; set; } = [];

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }

    /// <summary>The target set for <paramref name="kind"/>, or null when none was chosen.</summary>
    public PlanTargets? TargetsFor(SegmentKind kind) =>
        this.Targets.FirstOrDefault(targets => targets.Kind == kind);

    /// <summary>Sets, or with null clears, the lap-time target for <paramref name="kind"/>.</summary>
    public void SetLapTimeTarget(SegmentKind kind, PlanTarget? target)
    {
        PlanTargets? targets = this.TargetsFor(kind);
        if (targets is null)
        {
            if (target is null)
            {
                return;
            }

            targets = new PlanTargets { Kind = kind };
            this.Targets.Add(targets);
        }

        targets.LapTime = target;
    }
}

/// <summary>A qualifying or race segment of a plan, planned and/or actually tracked.</summary>
public sealed class PlanSegment
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("kind")]
    public SegmentKind Kind { get; set; }

    [JsonPropertyName("source")]
    public SegmentSource Source { get; set; } = SegmentSource.Manual;

    [JsonPropertyName("sourceConfidence")]
    public DetectionConfidence SourceConfidence { get; set; } = DetectionConfidence.None;

    [JsonPropertyName("plannedStart")]
    public DateTimeOffset? PlannedStart { get; set; }

    [JsonPropertyName("plannedEnd")]
    public DateTimeOffset? PlannedEnd { get; set; }

    [JsonPropertyName("actualStart")]
    public DateTimeOffset? ActualStart { get; set; }

    [JsonPropertyName("actualEnd")]
    public DateTimeOffset? ActualEnd { get; set; }

    /// <summary>Session type reported by live telemetry while tracking (e.g. "Race").</summary>
    [JsonPropertyName("liveSessionType")]
    public string LiveSessionType { get; set; } = "";

    /// <summary>Race length format inferred from telemetry, for mismatch detection.</summary>
    [JsonPropertyName("detectedRaceFormat")]
    public RaceLengthFormat DetectedRaceFormat { get; set; } = RaceLengthFormat.Unknown;

    [JsonPropertyName("laps")]
    public List<LapSummary> Laps { get; set; } = [];

    /// <summary>
    /// Unknown fields are carried rather than dropped, so a plan written by another build
    /// survives a round trip through this one.
    /// </summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

/// <summary>A single completed lap's summary within a tracked segment.</summary>
public sealed class LapSummary
{
    [JsonPropertyName("lapNumber")]
    public int LapNumber { get; set; }

    [JsonPropertyName("isValid")]
    public bool IsValid { get; set; } = true;

    [JsonPropertyName("lapTimeSeconds")]
    public double LapTimeSeconds { get; set; }

    [JsonPropertyName("sectorsSeconds")]
    public List<double> SectorsSeconds { get; set; } = [];

    [JsonPropertyName("fuelUsedLiters")]
    public double? FuelUsedLiters { get; set; }

    [JsonPropertyName("fuelRemainingLiters")]
    public double? FuelRemainingLiters { get; set; }

    [JsonPropertyName("tireSummary")]
    public string? TireSummary { get; set; }

    [JsonPropertyName("electronicsSummary")]
    public string? ElectronicsSummary { get; set; }

    [JsonPropertyName("setupReference")]
    public string? SetupReference { get; set; }
}

// CaptureManifest was the seam for #101's 60 Hz time-gridded capture, which the Live Compare
// design rejects (docs/internals/live-compare.md "Traces"): the corpus is position-gridded, two laps
// sampled by time never share an x-grid, and 60 Hz is sparse in slow corners and wasteful on
// straights. Nothing ever wrote it. Per-lap channel traces (#194) replace it, stored outside
// the plan entirely, so leaving a captureRateHz field here would only invite someone to build
// the design that was ruled out.

/// <summary>A warning surfaced against a plan (e.g. detected race format mismatch).</summary>
public sealed class PlanWarning
{
    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("message")]
    public string Message { get; set; } = "";

    [JsonPropertyName("createdAt")]
    public DateTimeOffset CreatedAt { get; set; }
}
