namespace Sprint.Desktop.Features.Analysis;

/// <summary>
/// How a run went, over the laps that say something about the car: its pace, how evenly it was
/// driven, how much it dropped off and what it used. What practice compares runs (setups, tyres) by,
/// where a single fast lap says little.
/// <para>
/// A lap counts unless it went through the pit lane (an out-lap or an in-lap) or is more than 7 %
/// off the run's fastest counted lap (a spin, a stop on track). A lap recorded before the recorder
/// knew the pit lane (<see cref="CorpusLap.PitLane"/> null) is taken as an out-lap when it is the
/// first of its run, since every run starts in the garage.
/// </para>
/// </summary>
/// <param name="Counted">How many laps count.</param>
/// <param name="PaceSeconds">The median of the counted laps; null with none.</param>
/// <param name="SpreadSeconds">Their standard deviation; null with fewer than two.</param>
/// <param name="DropOffSecondsPerLap">Seconds lost per lap over the run (least squares over lap number); null with fewer than three.</param>
/// <param name="FuelPerLapLiters">The mean fuel of the counted laps that recorded it; null when none did.</param>
/// <param name="CountedLaps">The lap numbers that count, in lap order.</param>
public sealed record RunPace(
    int Counted,
    double? PaceSeconds,
    double? SpreadSeconds,
    double? DropOffSecondsPerLap,
    double? FuelPerLapLiters,
    IReadOnlyList<int> CountedLaps)
{
    /// <summary>A lap slower than this share of the run's fastest says nothing about the car.</summary>
    public const double SlowLapRatio = 1.07;

    /// <summary>
    /// The figures of one run's laps. <paramref name="knowsRuns"/>: the laps came with their run
    /// (a recorded outing), so the first of them left the garage.
    /// </summary>
    public static RunPace Of(IEnumerable<CorpusLap> laps, bool knowsRuns)
    {
        ArgumentNullException.ThrowIfNull(laps);
        List<CorpusLap> ordered = [.. laps.OrderBy(lap => lap.LapNumber)];
        IReadOnlySet<int> counting = Counting(ordered.Select(lap => (lap.LapNumber, lap.LapTimeSeconds, lap.PitLane)), knowsRuns);
        List<CorpusLap> counted = [.. ordered.Where(lap => counting.Contains(lap.LapNumber))];
        if (counted.Count == 0)
        {
            return new RunPace(0, null, null, null, null, []);
        }

        double[] times = [.. counted.Select(lap => lap.LapTimeSeconds)];
        double[] fuel = [.. counted.Select(lap => lap.FuelUsedLiters).OfType<double>().Where(liters => liters > 0)];

        return new RunPace(
            counted.Count,
            Median(times),
            times.Length >= 2 ? Spread(times) : null,
            counted.Count >= 3 ? Slope(counted) : null,
            fuel.Length > 0 ? fuel.Average() : null,
            [.. counted.Select(lap => lap.LapNumber)]);
    }

    /// <summary>
    /// The lap numbers of one run's timed laps that count (the rule above). Shared with
    /// <see cref="Setup.SetupDriving"/>, so a setup's figures and its runs' figures agree.
    /// </summary>
    public static IReadOnlySet<int> Counting(IEnumerable<(int LapNumber, double Seconds, bool? PitLane)> laps, bool knowsRuns)
    {
        ArgumentNullException.ThrowIfNull(laps);
        List<(int LapNumber, double Seconds, bool? PitLane)> ordered = [.. laps.Where(lap => lap.Seconds > 0).OrderBy(lap => lap.LapNumber)];
        List<(int LapNumber, double Seconds, bool? PitLane)> onTrack = [.. ordered.Where((lap, index) => lap.PitLane switch
        {
            true => false,
            false => true,
            null => !(knowsRuns && index == 0),
        })];
        if (onTrack.Count == 0)
        {
            return new HashSet<int>();
        }

        double limit = onTrack.Min(lap => lap.Seconds) * SlowLapRatio;
        return onTrack.Where(lap => lap.Seconds <= limit).Select(lap => lap.LapNumber).ToHashSet();
    }

    /// <summary>The middle value, or the mean of the two middle ones.</summary>
    public static double Median(IReadOnlyCollection<double> values)
    {
        double[] sorted = [.. values.Order()];
        int middle = sorted.Length / 2;
        return sorted.Length % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }

    private static double Spread(double[] values)
    {
        double mean = values.Average();
        return Math.Sqrt(values.Sum(value => (value - mean) * (value - mean)) / values.Length);
    }

    /// <summary>The least-squares slope of lap time over lap number: positive when the run got slower.</summary>
    private static double Slope(IReadOnlyList<CorpusLap> laps)
    {
        double meanX = laps.Average(lap => (double)lap.LapNumber);
        double meanY = laps.Average(lap => lap.LapTimeSeconds);
        double covariance = laps.Sum(lap => (lap.LapNumber - meanX) * (lap.LapTimeSeconds - meanY));
        double variance = laps.Sum(lap => (lap.LapNumber - meanX) * (lap.LapNumber - meanX));
        return variance == 0 ? 0 : covariance / variance;
    }
}
