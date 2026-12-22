using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sprint.Desktop.Features.SessionPlanning;

// The lap-history corpus (#179). Sprint-owned, game-agnostic records with two writers —
// the always-on recorder and (later) the results importer — and one reader. Deliberately
// separate from SessionPlan: plans stay a short curated list the user made on purpose,
// while this grows to hundreds of sessions and must not bury them.
//
// Every qualifier is nullable. An import can never supply conditions or fuel, so
// filtering on them now would discard imported laps; not recording them at all would be
// unrecoverable. Record generously, filter later.

/// <summary>
/// Which kind of session a history record came from.
/// <para>
/// This is an <em>on-disk format</em> and deliberately not the telemetry contract's
/// <c>SessionType</c>: typing years of stored history with a live contract would let a
/// future contract rename silently change how that history deserialises. It also carries
/// kinds the live contract has no concept of (<see cref="TestDay"/>).
/// </para>
/// </summary>
public enum HistorySessionKind
{
    Practice,
    Qualifying,
    Race,
    Warmup,
    TestDay,
    Unknown,
}

/// <summary>Where a history session's laps came from.</summary>
public enum LapHistoryOrigin
{
    /// <summary>Sprint watched the laps being driven, so richer per-lap data exists.</summary>
    Recorded,

    /// <summary>Parsed from a file the game wrote. No fuel, no conditions, no trace.</summary>
    Imported,

    /// <summary>
    /// Somebody else's lap, received as a lap file (#198). Carries channels
    /// but none of the driver's own context — no fuel, no setup, no conditions.
    /// </summary>
    Shared,
}

/// <summary>
/// How much a stored lap can honestly tell a consumer. Ordered from thinnest to richest, so a
/// caller can compare tiers rather than enumerate them.
/// </summary>
public enum LapTargetTier
{
    /// <summary>A lap time and nothing else. An imported lap, or a recorded one too partial to resample.</summary>
    TimeOnly,

    /// <summary>Position→time, so a position-accurate delta is possible.</summary>
    ReferenceCurve,

    /// <summary>Named channels on a metre-sized grid, so a channel-by-channel comparison is possible.</summary>
    FullTrace,
}

/// <summary>
/// The bucket a lap belongs to. <see cref="Game"/> + <see cref="TrackCourse"/> +
/// <see cref="CarModel"/> is the key, and both writers must map onto exactly these three:
/// if one wrote a venue where the other writes a course, one real context would split into
/// two buckets that never join and every statistic would silently use half the data.
/// </summary>
public sealed class LapHistoryContext
{
    [JsonPropertyName("game")]
    public string Game { get; set; } = "";

    /// <summary>The layout actually driven, not the venue — a shorter course must not drag the median.</summary>
    [JsonPropertyName("trackCourse")]
    public string TrackCourse { get; set; } = "";

    /// <summary>
    /// The car's name per <see cref="CarNames"/> (e.g. "Hypercar BMW", "LMP2 ELMS"), the field
    /// both writers can agree on. The game's own name when the car cannot be named — a livery for
    /// LMU history that predates the rule and could not be matched.
    /// </summary>
    [JsonPropertyName("carModel")]
    public string CarModel { get; set; } = "";

    /// <summary>The car's model as the game names it (e.g. "Oreca 07"). Detail, not part of the key; null when unknown.</summary>
    [JsonPropertyName("carType")]
    public string? CarType { get; set; }

    /// <summary>
    /// The entry that was driven (e.g. "DKR Engineering #3:ELMS26"), when the game names one apart
    /// from the model. Detail, not part of the key; null when unknown.
    /// </summary>
    [JsonPropertyName("livery")]
    public string? Livery { get; set; }

    /// <summary>
    /// Track length in metres, stored beside the key as a cross-check between writers
    /// (live lap distance vs an import's track length). Null when unknown.
    /// </summary>
    [JsonPropertyName("trackLengthMeters")]
    public double? TrackLengthMeters { get; set; }

    /// <summary>
    /// The car's class. Metadata, deliberately <em>not</em> part of the key, so a future
    /// "same class" fallback stays possible without re-bucketing history.
    /// </summary>
    [JsonPropertyName("carClass")]
    public string? CarClass { get; set; }

    /// <summary>
    /// The car's fuel tank in litres, as the game reported it while the session was recorded.
    /// Metadata like <see cref="CarClass"/>, not part of the key; imports never know it, and older
    /// recordings do not have it. The planner cuts a race into stints with it.
    /// </summary>
    [JsonPropertyName("fuelCapacityLiters")]
    public double? FuelCapacityLiters { get; set; }

    /// <summary>A field-for-field copy, for <see cref="LapHistorySession.Snapshot"/>.</summary>
    internal LapHistoryContext Copy() => (LapHistoryContext)this.MemberwiseClone();
}

/// <summary>
/// Conditions a session was driven in. All nullable: imports can never supply them, and
/// recording them now is what makes filtering by them possible later.
/// </summary>
public sealed class LapHistoryConditions
{
    [JsonPropertyName("pathWetness")]
    public double? PathWetness { get; set; }

    [JsonPropertyName("trackGripLevel")]
    public double? TrackGripLevel { get; set; }

    [JsonPropertyName("fuelMultiplier")]
    public double? FuelMultiplier { get; set; }

    [JsonPropertyName("tireMultiplier")]
    public double? TireMultiplier { get; set; }

    [JsonPropertyName("fixedSetup")]
    public bool? FixedSetup { get; set; }
}

/// <summary>One session's worth of laps for a single context.</summary>
public sealed class LapHistorySession
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("context")]
    public LapHistoryContext Context { get; set; } = new();

    [JsonPropertyName("kind")]
    public HistorySessionKind Kind { get; set; } = HistorySessionKind.Unknown;

    [JsonPropertyName("origin")]
    public LapHistoryOrigin Origin { get; set; } = LapHistoryOrigin.Recorded;

    [JsonPropertyName("startedAt")]
    public DateTimeOffset StartedAt { get; set; }

    [JsonPropertyName("endedAt")]
    public DateTimeOffset? EndedAt { get; set; }

    [JsonPropertyName("conditions")]
    public LapHistoryConditions Conditions { get; set; } = new();

    /// <summary>
    /// The setup the session was driven with, once the driver confirmed it (#188): a captured
    /// snapshot's id, or <c>SetupAssociation.Unknown</c> when it could not be identified. Null
    /// while nobody has been asked — the state that may still be asked about, and the only one
    /// that is not an answer.
    /// </summary>
    [JsonPropertyName("setupReference")]
    public string? SetupReference { get; set; }

    [JsonPropertyName("laps")]
    public List<LapHistoryRecord> Laps { get; set; } = [];

    /// <summary>
    /// Who drove this lap, when it did not come from this machine. Provenance is recorded
    /// rather than dropped so a shared lap can be a Live Compare target exactly like one of
    /// your own while still being honestly attributed (spec §2.7).
    /// </summary>
    [JsonPropertyName("sharedFrom")]
    public string? SharedFrom { get; set; }

    [JsonPropertyName("sharedAt")]
    public DateTimeOffset? SharedAt { get; set; }

    /// <summary>
    /// Identity of the shared lap, so importing the same one twice is a no-op. Null for laps
    /// this machine recorded — those are already identified by their session and lap number.
    /// </summary>
    [JsonPropertyName("sharedFingerprint")]
    public string? SharedFingerprint { get; set; }

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }

    /// <summary>
    /// A copy to hand to a write on another thread while the recorder keeps filling this session:
    /// its own lap list and context, which the recorder changes as it goes. The lap records are
    /// shared — a record is complete before it is added and never changed by the recorder after.
    /// Field for field rather than property by property, so a field added later is not silently
    /// left out of every save.
    /// </summary>
    public LapHistorySession Snapshot()
    {
        LapHistorySession copy = (LapHistorySession)this.MemberwiseClone();
        copy.Context = this.Context.Copy();
        copy.Laps = [.. this.Laps];
        return copy;
    }
}

/// <summary>
/// A note a driver left at a place on a lap, written afterwards in Analysis. It travels with the
/// lap when it is shared.
/// </summary>
/// <param name="DistanceMeters">Where on the lap, in metres from the line.</param>
/// <param name="Author">Who wrote it: the driver name in Settings when it was written.</param>
public sealed record LapNote(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("distanceMeters")] double DistanceMeters,
    [property: JsonPropertyName("text")] string Text,
    [property: JsonPropertyName("author")] string Author,
    [property: JsonPropertyName("createdAt")] DateTimeOffset CreatedAt)
{
    /// <summary>The longest note, in characters: a thought about a corner, not a report.</summary>
    public const int MaxTextLength = 500;

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; init; }
}

/// <summary>Per-corner tyre state at the end of a lap. Every value nullable.</summary>
public sealed class LapHistoryTire
{
    [JsonPropertyName("position")]
    public string Position { get; set; } = "";

    [JsonPropertyName("wearPercent")]
    public double? WearPercent { get; set; }

    [JsonPropertyName("compound")]
    public string? Compound { get; set; }

    /// <summary>Mean of the corner's available temperature readings, in Celsius.</summary>
    [JsonPropertyName("tempAverageCelsius")]
    public double? TempAverageCelsius { get; set; }

    [JsonPropertyName("pressureKpa")]
    public double? PressureKPa { get; set; }
}

/// <summary>
/// Whether a lap's observed positions span enough of the lap to describe it honestly.
/// <para>
/// Shared by both stored tiers on purpose. A lap that produced a reference curve but no
/// channel trace — or the reverse — would be a tier the UI has no words for, so the two must
/// accept and reject exactly the same laps.
/// </para>
/// </summary>
public static class LapCompleteness
{
    /// <summary>A trace that starts later than this joined the lap in progress.</summary>
    public const double StartMax = 0.2;

    /// <summary>A trace that ends earlier than this describes an out lap or an aborted one.</summary>
    public const double EndMin = 0.8;

    public const int MinSamples = 8;

    /// <summary>
    /// The largest unobserved stretch tolerated, as a fraction of the lap. Sized against the
    /// reference curve's output interval rather than against a trace's much finer grid: the
    /// question is whether the driving was seen at all, and seconds of unobserved driving is
    /// the same amount of missing lap whichever tier is being built from it.
    /// <para>
    /// A lap seen at the line and again from half distance passes the two end guards, and
    /// interpolating across the hole would draw a straight line through corners nobody saw.
    /// </para>
    /// </summary>
    public const double MaxGap = LapReferenceCurve.PositionStepDefault * 10;

    /// <summary>Positions must be supplied in ascending order.</summary>
    public static bool IsComplete(IReadOnlyList<double> positions)
    {
        ArgumentNullException.ThrowIfNull(positions);

        if (positions.Count < MinSamples
            || positions[0] > StartMax
            || positions[^1] < EndMin)
        {
            return false;
        }

        for (int i = 1; i < positions.Count; i++)
        {
            if (positions[i] - positions[i - 1] > MaxGap)
            {
                return false;
            }
        }

        return true;
    }
}

/// <summary>
/// How a lap was driven, not just how long it took: elapsed lap time resampled at a fixed
/// fraction of the track, from the start of the lap to the finish line. This is what lets a
/// lap chosen as a target drive a position-accurate delta rather than a single number.
/// <para>
/// Only the times are stored — the position of index <c>i</c> is <c>i * PositionStep</c>.
/// Storing the positions as well would double the size of the corpus's largest field to
/// record numbers that are already known by construction.
/// </para>
/// <para>
/// Deliberately says nothing about where it came from. The always-on recorder produces it
/// today and detailed trace capture (#101) may supersede that source later; a consumer that
/// branched on the producer would have to be rewritten when it does.
/// </para>
/// </summary>
public sealed class LapReferenceCurve
{
    /// <summary>The sampling interval as a fraction of a lap — ~0.5 % of the track.</summary>
    public const double PositionStepDefault = 0.005;

    // Milliseconds are the resolution the sims report and the resolution any delta is shown
    // at; further digits would grow every history file on disk with noise.
    private const int TimeDecimals = 3;

    // Degenerate-interval guard for the interpolation divisor.
    private const double PositionEpsilon = 1e-6;

    [JsonPropertyName("positionStep")]
    public double PositionStep { get; set; } = PositionStepDefault;

    /// <summary>
    /// Elapsed lap time in seconds at each sampled position, index <c>i</c> being track
    /// position <c>i * PositionStep</c>. The last entry is the lap's own time, at the line.
    /// </summary>
    [JsonPropertyName("timesSeconds")]
    public List<double> TimesSeconds { get; set; } = [];

    /// <summary>
    /// Resamples one lap's raw position→time samples onto the fixed interval, or returns
    /// null when they do not span enough of the lap to describe it honestly — a partial or
    /// aborted lap must yield no curve rather than a misleading one.
    /// </summary>
    /// <param name="samples">
    /// The lap's observed samples, strictly ascending in position.
    /// </param>
    /// <param name="lapTimeSeconds">The lap's completed time, the only time known to be true at the line.</param>
    public static LapReferenceCurve? FromSamples(
        IReadOnlyList<(double Position, double Time)> samples,
        double lapTimeSeconds)
    {
        ArgumentNullException.ThrowIfNull(samples);

        // The recorder only files laps the game gave a completed time for, but this factory is
        // the seam a future trace source writes through too, and past the last sample the lap
        // total is the only time it can state — an absent one would be stated as zero.
        // The completeness guards the live delta path already applies
        // (Features/Live/DeltaTracker), plus the mid-lap hole guard a stored curve needs and a
        // live one does not — shared with the channel trace so the tiers never disagree.
        if (lapTimeSeconds <= 0
            || !LapCompleteness.IsComplete([.. samples.Select(sample => sample.Position)]))
        {
            return null;
        }

        int count = (int)Math.Round(1.0 / PositionStepDefault) + 1;
        List<double> times = new List<double>(count);
        int index = 0;
        for (int i = 0; i < count; i++)
        {
            double position = i * PositionStepDefault;
            if (position <= samples[0].Position)
            {
                // Before the first sample nothing was observed; holding the first reading is
                // what the live delta reference does at the same edge.
                times.Add(Round(samples[0].Time));
                continue;
            }

            if (position >= samples[^1].Position)
            {
                times.Add(Round(lapTimeSeconds));
                continue;
            }

            // Both series ascend, so the bracketing sample only ever moves forward.
            while (samples[index + 1].Position <= position)
            {
                index++;
            }

            (double startPosition, double startTime) = samples[index];
            (double endPosition, double endTime) = samples[index + 1];
            double span = endPosition - startPosition;
            times.Add(Round(span <= PositionEpsilon
                ? startTime
                : startTime + ((endTime - startTime) * ((position - startPosition) / span))));
        }

        return new LapReferenceCurve { PositionStep = PositionStepDefault, TimesSeconds = times };
    }

    private static double Round(double seconds) => Math.Round(seconds, TimeDecimals);
}

/// <summary>
/// One completed lap. Times and validity are always present so a reader can exclude
/// invalid laps; everything else is null when the source could not supply it.
/// </summary>
public sealed class LapHistoryRecord
{
    [JsonPropertyName("lapNumber")]
    public int LapNumber { get; set; }

    [JsonPropertyName("isValid")]
    public bool IsValid { get; set; } = true;

    [JsonPropertyName("lapTimeSeconds")]
    public double LapTimeSeconds { get; set; }

    [JsonPropertyName("sectorsSeconds")]
    public List<double> SectorsSeconds { get; set; } = [];

    /// <summary>
    /// Top speed reached on the lap, in km/h. Null when the source did not state one — the
    /// live recorder does not measure it today, while an imported archive does.
    /// </summary>
    [JsonPropertyName("topSpeedKph")]
    public double? TopSpeedKph { get; set; }

    [JsonPropertyName("fuelUsedLiters")]
    public double? FuelUsedLiters { get; set; }

    [JsonPropertyName("fuelRemainingLiters")]
    public double? FuelRemainingLiters { get; set; }

    /// <summary>
    /// Virtual energy used over the lap. Not optional detail in LMU: a hypercar stint is
    /// energy-limited as much as fuel-limited, so a fuel-only record predicts stint lengths
    /// the car cannot actually run.
    /// </summary>
    [JsonPropertyName("virtualEnergyUsed")]
    public double? VirtualEnergyUsed { get; set; }

    [JsonPropertyName("virtualEnergyRemaining")]
    public double? VirtualEnergyRemaining { get; set; }

    [JsonPropertyName("tires")]
    public List<LapHistoryTire> Tires { get; set; } = [];

    /// <summary>The front tyres' compound as the game named it, or null when no front corner said.</summary>
    [JsonIgnore]
    public string? FrontCompound => this.CompoundOf("FrontLeft", "FrontRight");

    /// <summary>The rear tyres' compound as the game named it, or null when no rear corner said.</summary>
    [JsonIgnore]
    public string? RearCompound => this.CompoundOf("RearLeft", "RearRight");

    private string? CompoundOf(string left, string right) =>
        this.Tires.FirstOrDefault(tire => tire.Position == left && tire.Compound is not null)?.Compound
        ?? this.Tires.FirstOrDefault(tire => tire.Position == right && tire.Compound is not null)?.Compound;

    /// <summary>
    /// How the lap was driven, when a position trace was available. Null otherwise: an
    /// imported lap has none and never will, so it degrades to a scalar target.
    /// </summary>
    [JsonPropertyName("referenceCurve")]
    public LapReferenceCurve? ReferenceCurve { get; set; }

    /// <summary>
    /// The id of this lap's channel trace in the trace store, when one was written and has not
    /// been pruned. Null otherwise.
    /// <para>
    /// A pointer rather than the trace itself: a history session is rewritten on every lap
    /// crossing, and a trace is two orders of magnitude larger than everything else in the
    /// document put together. Retention clears this when it deletes the file, so a stored
    /// record never claims a trace that is no longer there.
    /// </para>
    /// </summary>
    [JsonPropertyName("traceId")]
    public string? TraceId { get; set; }

    /// <summary>
    /// Whether this lap can drive a channel-by-channel comparison — the third and richest tier,
    /// above <see cref="HasReferenceCurve"/>.
    /// </summary>
    [JsonIgnore]
    public bool HasChannelTrace => !string.IsNullOrEmpty(this.TraceId);

    /// <summary>
    /// Whether this lap can honestly drive a position-accurate delta. A reader has to be
    /// able to tell the two tiers apart, and a curve that came back off disk truncated is no
    /// more usable than no curve at all.
    /// </summary>
    [JsonIgnore]
    public bool HasReferenceCurve =>
        this.ReferenceCurve is { PositionStep: > 0, TimesSeconds.Count: > 1 };

    /// <summary>Practice-program tag. Written once practice programs exist; null until then.</summary>
    [JsonPropertyName("programType")]
    public string? ProgramType { get; set; }

    [JsonPropertyName("programId")]
    public string? ProgramId { get; set; }

    [JsonPropertyName("runId")]
    public string? RunId { get; set; }

    /// <summary>
    /// The session plan that was active (armed or tracking) when the lap crossed the line: which
    /// weekend it was driven for. Null without one, for imports, and for laps recorded before this
    /// was kept.
    /// </summary>
    [JsonPropertyName("planId")]
    public string? PlanId { get; set; }

    /// <summary>
    /// Which drive out of the garage the lap belongs to, counted up within its session. A new
    /// one starts each time the car leaves the garage, the only place its setup can change, so
    /// every lap of one outing was driven with one setup. Not the practice-program
    /// <see cref="RunId"/>. Null when the source could not tell (imports, laps recorded before
    /// outings were): the whole session reads as one.
    /// </summary>
    [JsonPropertyName("outing")]
    public int? Outing { get; set; }

    /// <summary>
    /// Whether the car was in the pit lane or the garage at any point of the lap: an out-lap or an
    /// in-lap, which say nothing about the car's pace (<see cref="Analysis.RunPace"/>). Null for laps
    /// recorded before this was kept, and for imports.
    /// </summary>
    [JsonPropertyName("pitLane")]
    public bool? PitLane { get; set; }

    /// <summary>When the car crossed the line to finish the lap. Null for imported laps.</summary>
    [JsonPropertyName("completedAt")]
    public DateTimeOffset? CompletedAt { get; set; }

    /// <summary>
    /// The notes that came with a lap somebody shared, read-only here. The driver's own notes are
    /// not kept on the record but in <c>LapNotes</c>: the recorder rewrites the session it is
    /// filling from its own copy, which would drop a note written while it is still being driven.
    /// </summary>
    [JsonPropertyName("notes")]
    public List<LapNote> Notes { get; set; } = [];

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}
