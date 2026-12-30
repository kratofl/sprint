using System.Globalization;
using System.Text.RegularExpressions;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Games;

namespace Sprint.Desktop.Features.Sharing;

/// <summary>The outcome of reading a telemetry CSV: the lap, or what to tell the driver.</summary>
public sealed record TelemetryCsvReadResult(TelemetryCsvLap? Lap, string Error);

/// <summary>
/// One lap from a telemetry CSV as Bealien exports it ("telemetry-L5.csv"): a shared distance
/// column, then the lap's own columns under its number ("L5 speed [m/s]"), a hundred rows a second.
/// <para>
/// The file names neither track, car nor driver, so it cannot be filed as it is: the driver says
/// what it is (<see cref="ToSharedLap"/>), with the track suggested from the lap's length
/// (<see cref="SuggestTrack"/>). Its pedals, steering and gear already count the way Sprint's do.
/// </para>
/// </summary>
public sealed partial class TelemetryCsvLap
{
    private const string DistanceColumn = "distance [m]";

    /// <summary>
    /// How far the last row may be from the line for a track to be suggested. The distance is
    /// written ten times a second, so a whole lap ends up to about ten metres short.
    /// </summary>
    private const double SuggestWithinMeters = 20;

    /// <summary>How far a lap may run past a track's length, for rounding, and still suggest it.</summary>
    private const double SuggestPastMeters = 1;

    /// <summary>The share of a track's length the lap may be off by and still be a lap of it.</summary>
    private const double LengthTolerance = 0.01;

    private readonly IReadOnlyList<Row> _rows;

    private TelemetryCsvLap(int lapNumber, IReadOnlyList<Row> rows)
    {
        this.LapNumber = lapNumber;
        this._rows = rows;
    }

    /// <summary>One row, in Sprint's units.</summary>
    private readonly record struct Row(double Meters, double Seconds, float SpeedKph, float Throttle, float Brake, float Steering, int Gear);

    /// <summary>The lap's number in the session it was driven in, as its columns name it.</summary>
    public int LapNumber { get; }

    private double DrivenMeters => this._rows[^1].Meters;

    /// <summary>Reads a CSV. Never throws for bad input: the error says what is wrong with the file.</summary>
    public static TelemetryCsvReadResult Read(TextReader reader)
    {
        ArgumentNullException.ThrowIfNull(reader);

        string[] header = Cells(reader.ReadLine() ?? "");
        if (header[0] != DistanceColumn)
        {
            return Failed("That CSV is not a telemetry lap Sprint knows.");
        }

        Dictionary<string, int> columns = new(StringComparer.Ordinal);
        HashSet<string> laps = new(StringComparer.Ordinal);
        for (int i = 1; i < header.Length; i++)
        {
            Match match = LapColumn().Match(header[i]);
            if (match.Success)
            {
                laps.Add(match.Groups["lap"].Value);
                columns.TryAdd(match.Groups["column"].Value, i);
            }
        }

        if (laps.Count > 1)
        {
            return Failed("That CSV holds several laps. Export one lap at a time.");
        }

        string[] needed = ["time [ms]", "speed [m/s]", "throttle", "brake", "steering", "gear"];
        if (needed.FirstOrDefault(column => !columns.ContainsKey(column)) is { } missing)
        {
            return Failed($"That CSV has no \"{missing}\" column.");
        }

        if (!int.TryParse(laps.Single(), NumberStyles.None, CultureInfo.InvariantCulture, out int lapNumber))
        {
            return Failed("That CSV is not a telemetry lap Sprint knows.");
        }

        int[] at = [0, .. needed.Select(column => columns[column])];
        double[] values = new double[at.Length];
        List<Row> rows = [];
        int line = 1;
        while (reader.ReadLine() is { } text)
        {
            line++;
            if (string.IsNullOrWhiteSpace(text))
            {
                continue;
            }

            string[] cells = Cells(text);
            for (int i = 0; i < at.Length; i++)
            {
                if (at[i] >= cells.Length
                    || !double.TryParse(cells[at[i]], NumberStyles.Float, CultureInfo.InvariantCulture, out values[i])
                    || !double.IsFinite(values[i]))
                {
                    return Failed($"That CSV is damaged: line {line} could not be read.");
                }
            }

            // A trace runs forward along the track: a row from a car standing still adds nothing.
            if (rows.Count == 0 || values[0] > rows[^1].Meters)
            {
                rows.Add(new Row(
                    values[0],
                    values[1] / 1000,
                    (float)(values[2] * 3.6),
                    (float)values[3],
                    (float)values[4],
                    (float)values[5],
                    (int)Math.Round(values[6])));
            }
        }

        return rows.Count < LapCompleteness.MinSamples || rows[^1].Meters <= 0 || rows[^1].Seconds <= 0
            ? Failed("That CSV holds no driven lap.")
            : new TelemetryCsvReadResult(new TelemetryCsvLap(lapNumber, rows), "");
    }

    /// <summary>
    /// The track whose length fits the lap best, or null when none does. A lap ends short of the line,
    /// never past it, which tells Sebring from the 13 m shorter Paul Ricard. Layouts of one length (Spa's
    /// two) cannot be told apart: the first offered wins, and the driver can pick the other.
    /// </summary>
    public PlanPickerTrack? SuggestTrack(IReadOnlyList<PlanPickerTrack> tracks)
    {
        ArgumentNullException.ThrowIfNull(tracks);
        return tracks.Where(track => ShortBy(track) is >= -SuggestPastMeters and <= SuggestWithinMeters).MinBy(ShortBy);

        double ShortBy(PlanPickerTrack track) =>
            track.LengthMeters is { } length ? length - this.DrivenMeters : double.PositiveInfinity;
    }

    /// <summary>
    /// The lap's time. The rows stop just short of the line, so the last stretch is added at the
    /// speed the lap ended on once the track's length is known; without it, the last row's time.
    /// </summary>
    public double LapTimeSeconds(double? trackLengthMeters)
    {
        Row last = this._rows[^1];
        return trackLengthMeters is { } length && last.SpeedKph > 0
            ? last.Seconds + ((length - last.Meters) / (last.SpeedKph / 3.6))
            : last.Seconds;
    }

    /// <summary>
    /// The lap as one somebody shared, now that the driver said what it is; or why it cannot be that.
    /// </summary>
    /// <param name="car">The car's name per <see cref="CarNames"/>, as the picker offers it.</param>
    /// <param name="driver">Who drove it, or blank when the driver does not know.</param>
    public SharedLapOffer ToSharedLap(PlanPickerTrack track, string car, string? driver, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(track);
        ArgumentException.ThrowIfNullOrWhiteSpace(car);

        double length = track.LengthMeters ?? this.DrivenMeters;
        if (Math.Abs(length - this.DrivenMeters) > length * LengthTolerance)
        {
            return new SharedLapOffer(null, string.Create(
                CultureInfo.InvariantCulture,
                $"This lap is {this.DrivenMeters:F0} m long and {track.Circuit} is {length:F0} m. Pick the track it was driven on."));
        }

        double lapTime = this.LapTimeSeconds(track.LengthMeters);
        // Closed at the line, so the time runs on to it instead of jumping there from the last row.
        LapChannelTrace? trace = LapChannelTrace.FromSamples(
            [
                .. this._rows.Where(row => row.Meters < length).Select(row => Sample(row, row.Meters / length, row.Seconds)),
                Sample(this._rows[^1], 1, lapTime),
            ],
            lapTime,
            length);
        if (trace is null)
        {
            return new SharedLapOffer(null, "That CSV does not hold the whole lap.");
        }

        GameCar? known = GameCarCatalog.Cars(PlanPicker.DefaultGame)
            .FirstOrDefault(candidate => CarNames.Name(candidate.CarClass, candidate.Championship, candidate.Model) == car);
        return new SharedLapOffer(
            new SharedLap(
                new LapProvenance { SharedBy = string.IsNullOrWhiteSpace(driver) ? null : driver.Trim(), SharedAt = now },
                new LapHistoryContext
                {
                    Game = PlanPicker.DefaultGame,
                    TrackCourse = track.Track,
                    // Only a length the game gave: the lap's own is a few metres short.
                    TrackLengthMeters = track.LengthMeters,
                    CarModel = car,
                    CarClass = known?.CarClass,
                    CarType = known?.Model,
                },
                this.LapNumber,
                lapTime,
                trace),
            "");
    }

    private static LapTraceSample Sample(Row row, double position, double seconds) =>
        new(position, row.SpeedKph, row.Throttle, row.Brake, row.Steering, row.Gear, seconds);

    private static string[] Cells(string line) => line.Split(',', StringSplitOptions.TrimEntries);

    private static TelemetryCsvReadResult Failed(string error) => new(null, error);

    [GeneratedRegex(@"^L(?<lap>\d+) (?<column>.+)$")]
    private static partial Regex LapColumn();
}
