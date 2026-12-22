using Sprint.Desktop.Api.Games;

namespace Sprint.Games.LeMansUltimate.Results;

/// <summary>
/// Le Mans Ultimate's results archive (<c>UserData\Log\Results\*.xml</c>) as Sprint records.
/// This is the boundary the game-native <see cref="LmuSessionResult"/> stops at: callers see
/// <see cref="ImportedSession"/> only, so the corpus — and the planner behind it — never
/// depends on the sim's XML.
/// </summary>
public sealed class LmuResultsImporter : IResultsImporter
{
    // A history bucket is keyed by game as well as track and car, so both writers must spell
    // it identically — one shared constant instead of a literal per writer. The import tests
    // additionally pin it against a mapped live frame.
    private const string GameName = LeMansUltimateGameData.GameName;

    private readonly LmuResultsReader _reader;

    // Who drives on this machine, as far as the archive has been walked for it (LocalDriverNames).
    private readonly List<string> _localNames = [];
    private IEnumerator<string>? _soloNames;

    /// <param name="directory">Directory holding the result XMLs. Need not exist yet.</param>
    public LmuResultsImporter(string directory)
        : this(new LmuResultsReader(directory))
    {
    }

    internal LmuResultsImporter(LmuResultsReader reader)
    {
        this._reader = reader;
    }

    /// <summary>
    /// Named, not pathed. This reads inside a sentence the driver sees ("Sprint found … in
    /// {SourceDescription}"), and a full install path is both unreadable there and tells them
    /// nothing about their own machine they did not already know. The actual directory stays
    /// available on the reader for diagnostics.
    /// </summary>
    public string SourceDescription => "the Le Mans Ultimate results folder";

    public IReadOnlyList<ResultsArchiveEntry> ListEntries() =>
        [.. this._reader.ListResultFiles().Select(file => new ResultsArchiveEntry(
            file.FullName,
            file.Length,
            file.LastWriteTimeUtc))];

    public ImportedSession? Read(ResultsArchiveEntry entry) =>
        this.Parse(entry) is { } result ? Map(result, this.LocalDriver(result)) : null;

    public ImportedSession? ReadAsStranger(ResultsArchiveEntry entry)
    {
        // Until an archive says who the local driver is, nobody in it is known to be a stranger.
        if (this.Parse(entry) is not { } result
            || result.Drivers.FirstOrDefault(driver => driver.IsPlayer) is not { } first
            || !this.LocalDriverNames().Any()
            || this.LocalDriverNames().Contains(first.Name, StringComparer.Ordinal))
        {
            return null;
        }

        return Map(result, first);
    }

    private LmuSessionResult? Parse(ResultsArchiveEntry entry)
    {
        ArgumentNullException.ThrowIfNull(entry);

        // The id is this importer's own key and a path only to this importer, so a key from
        // anywhere else names no file here — and File.Exists answers that without throwing on an
        // id that is not a path at all.
        return File.Exists(entry.Id) && this._reader.TryReadFile(entry.Id, out LmuSessionResult? result, out _) ? result : null;
    }

    /// <summary>
    /// The local driver's entry. An online result marks every human as a player and nothing else in
    /// it says whose machine wrote it, so there it is the entry under one of the local driver's
    /// names; null when none is in the file once, since a guess would file a stranger's laps as the
    /// driver's.
    /// </summary>
    private LmuDriverResult? LocalDriver(LmuSessionResult result)
    {
        if (result.Player is { } only)
        {
            return only;
        }

        List<LmuDriverResult> humans = [.. result.Drivers.Where(driver => driver.IsPlayer)];
        return humans.Count == 0
            ? null
            : this.LocalDriverNames()
                .Select(name => humans.Where(driver => string.Equals(driver.Name, name, StringComparison.Ordinal)).ToList())
                .FirstOrDefault(named => named.Count == 1)?[0];
    }

    /// <summary>
    /// The names in the sessions with one human in them, which can only be the local driver: newest
    /// first, more than one after a rename. The archive is walked once, and only as far as a caller
    /// asks: the newest solo session nearly always settles it.
    /// </summary>
    private IEnumerable<string> LocalDriverNames()
    {
        for (int index = 0; index < this._localNames.Count || this.FindNextName(); index++)
        {
            yield return this._localNames[index];
        }
    }

    /// <summary>Walks on to a solo session under a name not seen yet; false at the end of the archive.</summary>
    private bool FindNextName()
    {
        this._soloNames ??= this.SoloNames().GetEnumerator();
        while (this._soloNames.MoveNext())
        {
            if (!this._localNames.Contains(this._soloNames.Current, StringComparer.Ordinal))
            {
                this._localNames.Add(this._soloNames.Current);
                return true;
            }
        }

        return false;
    }

    private IEnumerable<string> SoloNames()
    {
        foreach (FileInfo file in this._reader.ListResultFiles())
        {
            if (this._reader.TryReadFile(file.FullName, out LmuSessionResult? result, out _)
                && result?.Player is { } only
                && !Blank(only.Name))
            {
                yield return only.Name;
            }
        }
    }

    /// <summary>
    /// Every livery the archive names, from any driver in any session: liveries are game
    /// content, so an AI entrant's names the same car a friend drove in that livery. Newest
    /// file first, so a livery the game re-badged keeps its latest statement.
    /// </summary>
    public IReadOnlyList<ResultsCar> ListCars()
    {
        Dictionary<string, ResultsCar> cars = new(StringComparer.Ordinal);
        foreach (LmuSessionResult session in this._reader.ReadAll().Sessions)
        {
            foreach (LmuDriverResult driver in session.Drivers)
            {
                if (Blank(driver.VehicleName) || Blank(driver.CarType) || cars.ContainsKey(driver.VehicleName))
                {
                    continue;
                }

                cars[driver.VehicleName] = new ResultsCar(
                    driver.VehicleName,
                    driver.CarType,
                    Blank(driver.CarClass) ? null : driver.CarClass,
                    ChampionshipOf(driver.Category));
            }
        }

        return [.. cars.Values];
    }

    private static ImportedSession? Map(LmuSessionResult result, LmuDriverResult? player)
    {
        // Without a player there is no driver whose history this is, and without a course or a
        // car model there is no bucket to file it in. Substituting the venue for a missing
        // course, or filing under a blank car, would create a bucket the live recorder can
        // never write to — the laps would be present but joined to nothing, which is worse
        // than not importing them. The recorder refuses a blank track or car for the same
        // reason.
        if (player is null
            || Blank(result.TrackCourse)
            || Blank(player.CarType))
        {
            return null;
        }

        return new ImportedSession(
            Game: GameName,
            // The course is the layout actually driven; the venue can name a site with
            // several layouts of very different lengths.
            TrackCourse: result.TrackCourse,
            CarModel: player.CarType,
            Kind: MapKind(result.SessionType),
            SessionTimeUtc: result.SessionTimeUtc,
            PlayerName: player.Name,
            // The archive scores the whole field; only the local player's laps are this
            // driver's history. Untimed out/in laps are kept as laps with no time, because
            // the writer, not the reader, decides what an untimed lap is worth.
            Laps: [.. player.Laps.Select(MapLap)])
        {
            // The parser reports an absent element as an empty string; a bucket qualifier that
            // was never stated must read as unknown, not as a car with no class.
            CarClass = Blank(player.CarClass) ? null : player.CarClass,
            TrackLengthMeters = result.TrackLengthMeters,
            Championship = ChampionshipOf(player.Category),
            Livery = Blank(player.VehicleName) ? null : player.VehicleName,
        };
    }

    /// <summary>
    /// The championship a category label leads with: "WEC 2026, Hypercar, BMW M Hybrid V8"
    /// names "WEC 2026". Null when the label is missing or states no class after it.
    /// </summary>
    private static string? ChampionshipOf(string category)
    {
        string[] parts = category.Split(',', StringSplitOptions.TrimEntries);
        return parts.Length >= 2 && !Blank(parts[0]) ? parts[0] : null;
    }

    private static ImportedLap MapLap(LmuLapResult lap) => new(
        lap.LapNumber,
        lap.LapTimeSeconds,
        Sectors(lap))
    {
        TopSpeedKph = lap.TopSpeedKph,
        FrontCompound = lap.FrontCompound,
        RearCompound = lap.RearCompound,
    };

    /// <summary>
    /// The lap's sector times, positionally: index <c>i</c> is sector <c>i+1</c>. Only the
    /// leading run of stated sectors is kept, so a file that omits sector 2 but states sector 3
    /// reports two sectors' worth of nothing rather than the third sector as the second.
    /// </summary>
    private static IReadOnlyList<double> Sectors(LmuLapResult lap)
    {
        double?[] stated = [lap.Sector1Seconds, lap.Sector2Seconds, lap.Sector3Seconds];
        List<double> sectors = new List<double>(stated.Length);
        foreach (double? sector in stated)
        {
            if (sector is not { } seconds)
            {
                break;
            }

            sectors.Add(seconds);
        }

        return sectors;
    }

    /// <summary>
    /// The sim's own session vocabulary onto the shared one. A session name this build of the
    /// game invented reads as unknown rather than being guessed into a bucket it may not
    /// belong in — the kind decides which laps a later scope filter considers.
    /// </summary>
    private static ImportedSessionKind MapKind(LmuSessionType type) => type switch
    {
        LmuSessionType.Practice => ImportedSessionKind.Practice,
        LmuSessionType.Qualifying => ImportedSessionKind.Qualifying,
        LmuSessionType.Warmup => ImportedSessionKind.Warmup,
        LmuSessionType.Race => ImportedSessionKind.Race,
        LmuSessionType.TestDay => ImportedSessionKind.TestDay,
        _ => ImportedSessionKind.Unknown,
    };

    private static bool Blank(string? value) => string.IsNullOrWhiteSpace(value);
}
