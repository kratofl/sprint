using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.SessionPlanning;

namespace Sprint.Desktop.Features.Setup;

/// <summary>How many laps were driven on one tyre choice: front and rear compound as the game named them.</summary>
public sealed record TyreChoice(string? Front, string? Rear, int Laps);

/// <summary>
/// How one setup version drove, over every run the driver put it on. <see cref="Laps"/> counts
/// every valid lap driven; the best, the median and the fuel come from the laps that count, by the
/// same rule as a run's figures in Analysis (<see cref="Analysis.RunPace"/>: no out-laps, in-laps or spins).
/// </summary>
public sealed record SetupDriven(
    string VersionId,
    int Laps,
    int Sessions,
    double? BestLapSeconds,
    double? MedianLapSeconds,
    double? FuelPerLapLiters,
    IReadOnlyList<TyreChoice> Tyres);

/// <summary>Sums up the laps driven on setup versions, from the runs the driver put them on (<see cref="RunSetups"/>).</summary>
public static class SetupDriving
{
    /// <summary>One summary per version in <paramref name="versionIds"/>, in that order; a version never driven has zero laps.</summary>
    public static IReadOnlyList<SetupDriven> Summarize(
        IReadOnlyList<string> versionIds,
        IEnumerable<LapHistorySession> sessions,
        IReadOnlyDictionary<string, IReadOnlyDictionary<int, RunSetup>> picks)
    {
        Dictionary<string, List<(string Session, LapHistoryRecord Lap, bool Counts)>> driven = versionIds
            .Distinct(StringComparer.Ordinal)
            .ToDictionary(id => id, _ => new List<(string, LapHistoryRecord, bool)>(), StringComparer.Ordinal);

        foreach (LapHistorySession session in sessions)
        {
            if (!picks.TryGetValue(session.Id, out IReadOnlyDictionary<int, RunSetup>? runs))
            {
                continue;
            }

            foreach (IGrouping<int, LapHistoryRecord> run in session.Laps.Where(lap => lap.IsValid && lap.LapTimeSeconds > 0).GroupBy(lap => lap.Outing ?? 0))
            {
                if (!runs.TryGetValue(run.Key, out RunSetup? setup) || !driven.TryGetValue(setup.SnapshotId, out List<(string, LapHistoryRecord, bool)>? laps))
                {
                    continue;
                }

                IReadOnlySet<int> counting = RunPace.Counting(run.Select(lap => (lap.LapNumber, lap.LapTimeSeconds, lap.PitLane)), knowsRuns: run.Key != 0);
                laps.AddRange(run.Select(lap => (session.Id, lap, counting.Contains(lap.LapNumber))));
            }
        }

        return [.. versionIds.Select(id => Summary(id, driven[id]))];
    }

    private static SetupDriven Summary(string versionId, List<(string Session, LapHistoryRecord Lap, bool Counts)> laps)
    {
        List<LapHistoryRecord> counted = [.. laps.Where(entry => entry.Counts).Select(entry => entry.Lap)];
        List<double> times = [.. counted.Select(lap => lap.LapTimeSeconds)];
        List<double> fuel = [.. counted.Select(lap => lap.FuelUsedLiters).OfType<double>().Where(liters => liters > 0)];
        return new SetupDriven(
            versionId,
            laps.Count,
            laps.Select(entry => entry.Session).Distinct(StringComparer.Ordinal).Count(),
            times.Count > 0 ? times.Min() : null,
            times.Count > 0 ? RunPace.Median(times) : null,
            fuel.Count > 0 ? fuel.Average() : null,
            [
                .. laps
                    .GroupBy(entry => (entry.Lap.FrontCompound, entry.Lap.RearCompound))
                    .Where(group => group.Key.FrontCompound is not null || group.Key.RearCompound is not null)
                    .Select(group => new TyreChoice(group.Key.FrontCompound, group.Key.RearCompound, group.Count()))
                    .OrderByDescending(choice => choice.Laps)
            ]);
    }
}
