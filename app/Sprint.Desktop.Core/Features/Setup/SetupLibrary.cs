using System.Security.Cryptography;
using System.Text;
using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Games;

namespace Sprint.Desktop.Features.Setup;

/// <summary>One setup the game stores, as the Setups list shows it.</summary>
/// <param name="Id">Sprint's key for the file: stable while the file stays where it is.</param>
/// <param name="Track">The folder the game files it under; <paramref name="TrackName"/> is how the driver says it.</param>
/// <param name="SavedAt">When the game last wrote the file.</param>
/// <param name="Versions">How many different contents Sprint has seen the file hold, at least one.</param>
/// <param name="CircuitId">The circuit the track folder belongs to ("silverstone" for Silverstone and Silverstone National alike); the Setups page groups by it.</param>
/// <param name="CircuitName">The circuit's name, or the track's own name when the catalog does not know it.</param>
/// <param name="Layout">The layout within its circuit ("National"), or the track's own name when the catalog does not know it.</param>
/// <param name="Session">The session it is for: the driver's tag, else what a Bealien name says; null when neither says.</param>
/// <param name="TaggedByDriver">Whether <paramref name="Session"/> and <paramref name="Style"/> are the driver's tag rather than the name's.</param>
/// <param name="Country">Where the track is (ISO 3166-1 alpha-2, "BE"), or null for a track the catalog does not know.</param>
public sealed record SetupListItem(
    string Id,
    string Name,
    string Track,
    string TrackName,
    string CircuitId,
    string CircuitName,
    string Layout,
    string Car,
    string? CarClass,
    string? Season,
    DateTimeOffset SavedAt,
    int Versions,
    SetupSession? Session,
    SetupStyle? Style,
    string? Version,
    bool TaggedByDriver,
    string? Country)
{
    /// <summary>
    /// The class as racing tags it ("HYP", "LMGT3", "LMP2 ELMS"), for the class colour. The season
    /// the file was saved for ("ELMS 2025") says which LMP2 it is: the ELMS and WEC cars are both
    /// the Oreca 07.
    /// </summary>
    public string ClassTag => CarNames.Tag(this.CarClass, CarNames.Name(this.CarClass, this.Season, this.Car));

    /// <summary>The car's make ("Porsche"), for its logo.</summary>
    public string? Make => CarNames.MakeOf(this.Car);

    /// <summary>
    /// The car as laps are filed under it ("LMP2 ELMS", "Hypercar BMW", <see cref="CarNames.Name"/>),
    /// so a session's setups can be told apart; the game's own car name when its class or make is unknown.
    /// </summary>
    public string CarName => CarNames.Name(this.CarClass, this.Season, this.Car) ?? this.Car;
}

/// <summary>One version of a setup: what the file held from <paramref name="SavedAt"/> on.</summary>
/// <param name="IsCurrent">Whether the file holds this version now.</param>
public sealed record SetupVersion(string Id, DateTimeOffset SavedAt, bool IsCurrent);

/// <summary>One version of a setup with every value the driver sets, and the setup's other versions.</summary>
/// <param name="ExportUnavailable">Why this version cannot be exported, or null when it can (<see cref="SetupLibrary.ExportFile"/>).</param>
public sealed record SetupSheet(SetupListItem Setup, string VersionId, IReadOnlyList<GameSetupReading> Readings, IReadOnlyList<SetupVersion> Versions, string? ExportUnavailable);

/// <summary>A setup version as a file to save where the driver picks: its suggested name and its bytes.</summary>
public sealed record SetupFile(string FileName, byte[] Contents);

/// <summary>
/// The setups the game stores, for the Setups pages. Each call looks at the game's folder
/// again, reads only the files that changed since the last look, and keeps every new content
/// as a version (<see cref="SetupCaptureService"/>), so a setup the game overwrote can still be
/// read as it was. Read-only towards the game: versions live in Sprint's own store.
/// <para>
/// What the last look found is kept in a <see cref="SetupIndex"/>, so after a restart only the
/// files the game changed meanwhile are read, and a version's values only when it is opened.
/// Without an index (the first start, or a lost one) the stored versions are read once to
/// rebuild it.
/// </para>
/// </summary>
public sealed class SetupLibrary
{
    /// <summary>Why a version captured before Sprint kept setup files cannot be exported.</summary>
    public const string NoOriginal = "Sprint kept this version's values but not its file, so it can't be exported.";

    private readonly IGameProvider _provider;
    private readonly ISetupSnapshotStore _store;
    private readonly SetupCaptureService _capture;
    private readonly SetupTags? _tags;
    private readonly SetupIndex? _index;
    private readonly ILog _log;
    private readonly Lock _gate = new();

    /// <summary>The file each id names, with the version it holds now, from the last look.</summary>
    private readonly Dictionary<string, IndexedSetupFile> _files = new(StringComparer.Ordinal);

    /// <summary>Every stored version, without its values, by the file it came from. Loaded on the first look.</summary>
    private Dictionary<string, List<IndexedSetupVersion>>? _versions;

    /// <summary>Whether the index on disk lags what this library knows.</summary>
    private bool _indexStale;

    private long _revision;

    /// <param name="tags">The driver's own tags on setups; without it, only the names say anything.</param>
    /// <param name="index">Where the last look is kept across restarts; without it, every start reads every setup again.</param>
    public SetupLibrary(IGameProvider provider, ISetupSnapshotStore store, ILog? log = null, SetupTags? tags = null, SetupIndex? index = null)
    {
        this._provider = provider ?? throw new ArgumentNullException(nameof(provider));
        this._store = store ?? throw new ArgumentNullException(nameof(store));
        this._tags = tags;
        this._index = index;
        this._log = log ?? NullLog.Instance;
        this._capture = new SetupCaptureService(store, log: this._log);
    }

    /// <summary>Whether the game stores setups Sprint can read at all.</summary>
    public bool Available => this._provider.Setups is not null;

    /// <summary>The folder Sprint reads setups from, or null when the game stores none.</summary>
    public string? Folder => this._provider.Setups?.WatchRoot;

    /// <summary>
    /// Counts the looks that found the game's setups changed (one saved, changed or deleted), so a
    /// page showing them knows to fetch again. Read without the library's gate: a look may hold it
    /// for a while, and the app's state reads this many times a second.
    /// </summary>
    public long Revision => Interlocked.Read(ref this._revision);

    /// <summary>Every setup the game stores now, newest first.</summary>
    public IReadOnlyList<SetupListItem> List()
    {
        lock (this._gate)
        {
            if (this._provider.Setups is not { } repository)
            {
                return [];
            }

            this.Refresh(repository);
            return
            [
                .. this._files
                    .Select(entry => this.Item(repository, entry.Key, entry.Value))
                    .OrderByDescending(item => item.SavedAt)
            ];
        }
    }

    /// <summary>
    /// Tags a setup with the session and style the driver says it is for; a null tag takes the
    /// driver's tag off. False, with the reason, when there is no such setup, nowhere to keep tags
    /// or the tags could not be saved.
    /// </summary>
    public bool Tag(string id, SetupTag? tag, out string error)
    {
        lock (this._gate)
        {
            error = "";
            if (this._tags is null)
            {
                error = "setup tags are not kept here";
                return false;
            }

            if (this._provider.Setups is { } repository)
            {
                this.Refresh(repository);
            }

            if (!this._files.ContainsKey(id))
            {
                error = "setup not found";
                return false;
            }

            if (!this._tags.Set(id, tag))
            {
                error = "the setup tags could not be saved";
                return false;
            }

            return true;
        }
    }

    /// <summary>
    /// One setup's values: the version the file holds now, or <paramref name="versionId"/>.
    /// Null when there is no such setup or version, or its stored values are gone; a current version
    /// whose values are gone is read from the game's file again.
    /// </summary>
    public SetupSheet? Sheet(string id, string? versionId = null)
    {
        lock (this._gate)
        {
            if (this._provider.Setups is not { } repository)
            {
                return null;
            }

            this.Refresh(repository);
            if (!this._files.TryGetValue(id, out IndexedSetupFile? file))
            {
                return null;
            }

            List<IndexedSetupVersion> versions = this.VersionsOf(file.Path);
            string shownId = versionId ?? file.CurrentVersion;
            if (versionId is not null && !versions.Any(version => string.Equals(version.Id, versionId, StringComparison.Ordinal)))
            {
                return null;
            }

            SetupSnapshot? shown = this._store.Load(shownId);
            if (shown is null)
            {
                // Its stored values are gone (deleted, or never written): forget the version, so a
                // file that still holds it is read and stored again by the look below.
                this._log.Warn($"Setup version '{shownId}' of '{file.Path}' could not be read; reading the file again");
                versions.RemoveAll(version => version.Id == shownId);
                if (shownId == file.CurrentVersion)
                {
                    this._files.Remove(id);
                }

                this._indexStale = true;
                this.Refresh(repository);
                if (versionId is not null || !this._files.TryGetValue(id, out file) || this._store.Load(file.CurrentVersion) is not { } reread)
                {
                    return null;
                }

                versions = this.VersionsOf(file.Path);
                shown = reread;
            }

            return new SetupSheet(
                this.Item(repository, id, file),
                shown.Id,
                [.. shown.Values.Select(value => repository.Describe(new GameSetupValue(value.Section, value.Key, value.RawValue))).OfType<GameSetupReading>()],
                [.. versions.Select(version => new SetupVersion(version.Id, version.SourceLastWriteUtc, version.Id == file.CurrentVersion))],
                shown.Original is null ? NoOriginal : null);
        }
    }

    /// <summary>
    /// One version of setup <paramref name="id"/> as a file to export: the file the game wrote,
    /// byte for byte. Sprint does not edit setups, so nothing in it is replaced. Null, with the
    /// reason, when there is no such setup or version, or Sprint has no original of it.
    /// </summary>
    public SetupFile? ExportFile(string id, string? versionId, out string error)
    {
        lock (this._gate)
        {
            error = "";
            if (this._provider.Setups is not { } repository)
            {
                error = "The game stores no setups Sprint can read.";
                return null;
            }

            this.Refresh(repository);
            if (!this._files.TryGetValue(id, out IndexedSetupFile? file)
                || (versionId is not null && !this.VersionsOf(file.Path).Any(candidate => string.Equals(candidate.Id, versionId, StringComparison.Ordinal)))
                || this._store.Load(versionId ?? file.CurrentVersion) is not { } version)
            {
                error = "That setup is no longer here.";
                return null;
            }

            if (version.Original is not { } original)
            {
                error = NoOriginal;
                return null;
            }

            string name = string.Concat(file.Name.Split(Path.GetInvalidFileNameChars())).Trim();
            return new SetupFile((name.Length > 0 ? name : "setup") + repository.FileExtension, original);
        }
    }

    /// <summary>
    /// The version of setup <paramref name="id"/> a run that started at <paramref name="at"/>
    /// was driven with: the newest one the file held by then, since the game reads the file when
    /// the car leaves the garage. A run older than every version Sprint kept gets the oldest.
    /// Null when there is no such setup.
    /// </summary>
    public RunSetup? VersionAt(string id, DateTimeOffset at)
    {
        lock (this._gate)
        {
            if (this._provider.Setups is not { } repository)
            {
                return null;
            }

            this.Refresh(repository);
            if (!this._files.TryGetValue(id, out IndexedSetupFile? file))
            {
                return null;
            }

            List<IndexedSetupVersion> versions = this.VersionsOf(file.Path);
            string versionId = versions.FirstOrDefault(candidate => candidate.SourceLastWriteUtc <= at)?.Id
                ?? versions.LastOrDefault()?.Id
                ?? file.CurrentVersion;
            return new RunSetup(versionId, file.Name, id);
        }
    }

    /// <summary>
    /// Sprint's guess at the setup a run that started at <paramref name="at"/> was driven with,
    /// for a run the driver put none on: of the setups for <paramref name="carName"/> (as laps
    /// file it, <see cref="SetupListItem.CarName"/>) at <paramref name="circuitId"/>, the version
    /// the game wrote last before then, since a driver saves before driving and the game reads the
    /// file when the car leaves the garage. Null when no setup for them was saved before.
    /// <para>
    /// The app's state asks for it on every poll, so this never waits: it reads only what the last
    /// look found, and false (with no guess) means a look holds the library right now; ask again later.
    /// </para>
    /// </summary>
    public bool TryGuess(string carName, string circuitId, DateTimeOffset at, out RunSetup? guess)
    {
        guess = null;
        if (!this._gate.TryEnter())
        {
            return false;
        }

        try
        {
            if (this._provider.Setups is not { } repository)
            {
                return true;
            }

            if (this._versions is null)
            {
                this.LoadIndex();
            }

            (IndexedSetupVersion Version, string Id, string Name)? latest = null;
            foreach ((string id, IndexedSetupFile file) in this._files)
            {
                SetupListItem item = this.Item(repository, id, file);
                if (!string.Equals(item.CarName, carName, StringComparison.OrdinalIgnoreCase) || !string.Equals(item.CircuitId, circuitId, StringComparison.Ordinal))
                {
                    continue;
                }

                IndexedSetupVersion? version = this.VersionsOf(file.Path).FirstOrDefault(candidate => candidate.SourceLastWriteUtc <= at);
                if (version is not null && (latest is not { } found || version.SourceLastWriteUtc > found.Version.SourceLastWriteUtc))
                {
                    latest = (version, id, file.Name);
                }
            }

            guess = latest is { } best ? new RunSetup(best.Version.Id, best.Name, best.Id) : null;
            return true;
        }
        finally
        {
            this._gate.Exit();
        }
    }

    /// <summary>
    /// Looks at the game's folder now, keeping any setup saved since the last look as a version.
    /// Called when the car leaves the garage, so the version driven is kept even if the game
    /// overwrites the file before anyone opens the Setups page.
    /// </summary>
    public void Look()
    {
        lock (this._gate)
        {
            if (this._provider.Setups is { } repository)
            {
                this.Refresh(repository);
            }
        }
    }

    /// <summary>
    /// Looks at the game's folder again. A file whose timestamp has not moved is not read; a
    /// changed one is, and a content Sprint has not seen becomes a new version. A look that
    /// changed anything moves <see cref="Revision"/> and saves the index.
    /// </summary>
    private void Refresh(ISetupRepository repository)
    {
        Dictionary<string, List<IndexedSetupVersion>> stored = this._versions ?? this.LoadIndex();

        bool changed = false;
        HashSet<string> listed = new(StringComparer.Ordinal);
        foreach (GameSetupInfo info in repository.ListSetups())
        {
            string id = IdOf(info.Id);
            listed.Add(id);
            if (this._files.TryGetValue(id, out IndexedSetupFile? known) && known.LastWriteUtc == info.LastWriteUtc)
            {
                continue;
            }

            if (repository.Read(info) is not { } read)
            {
                // The game may be writing it right now; the next look tries again.
                this._log.Warn($"Skipping setup '{info.Id}': it could not be read");
                continue;
            }

            SetupSnapshot current = this._capture.Map(this._provider.Descriptor.Id, read);
            List<IndexedSetupVersion> versions = this.VersionsOf(info.Id);
            if (!versions.Any(version => version.Id == current.Id))
            {
                if (!this._store.Save(current))
                {
                    // Not stored, so not indexed either: the next look reads the file and tries again.
                    continue;
                }

                versions.Add(new IndexedSetupVersion(current.Id, current.SourceId, current.SourceLastWriteUtc, current.Original is not null));
            }
            else if (current.Original is not null)
            {
                // A version captured before Sprint kept files gets this one: the same values,
                // so it is that version's file.
                int bare = versions.FindIndex(version => version.Id == current.Id && !version.HasOriginal);
                if (bare >= 0 && this._store.Load(current.Id) is { } kept)
                {
                    kept.Original = current.Original;
                    if (this._store.Save(kept))
                    {
                        versions[bare] = versions[bare] with { HasOriginal = true };
                    }
                }
            }

            this._files[id] = new IndexedSetupFile(info.Id, info.Name, info.Track, info.LastWriteUtc, current.Id, current.VehicleDescriptor);
            changed = true;
        }

        foreach (string gone in this._files.Keys.Where(id => !listed.Contains(id)).ToList())
        {
            this._files.Remove(gone);
            changed = true;
        }

        if (changed)
        {
            Interlocked.Increment(ref this._revision);
            this._indexStale = true;
        }

        if (this._indexStale && this._index is not null)
        {
            this._index.Save(new SetupIndexContent(SetupIndex.CurrentFormat, [.. this._files.Values], [.. stored.Values.SelectMany(list => list)]));
            this._indexStale = false;
        }
    }

    /// <summary>
    /// What the last look found, from the index; without one, the versions from the stored
    /// snapshots themselves (read once, then indexed) and no files, so the look reads each.
    /// Returns the versions it set.
    /// </summary>
    private Dictionary<string, List<IndexedSetupVersion>> LoadIndex()
    {
        if (this._index?.Load() is { } stored)
        {
            foreach (IndexedSetupFile file in stored.Files)
            {
                this._files[IdOf(file.Path)] = file;
            }

            return this._versions = stored.Versions
                .GroupBy(version => version.SourceId, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(group => group.Key, group => group.ToList(), StringComparer.OrdinalIgnoreCase);
        }

        this._indexStale = true;
        return this._versions = this._store.LoadAll()
            .GroupBy(snapshot => snapshot.SourceId, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                group => group.Key,
                group => group.Select(snapshot => new IndexedSetupVersion(snapshot.Id, snapshot.SourceId, snapshot.SourceLastWriteUtc, snapshot.Original is not null)).ToList(),
                StringComparer.OrdinalIgnoreCase);
    }

    /// <summary>The versions stored for a file, newest first; the list is the one kept, so adding to it keeps the version.</summary>
    private List<IndexedSetupVersion> VersionsOf(string sourceId)
    {
        Dictionary<string, List<IndexedSetupVersion>> versions = this._versions ??= new(StringComparer.OrdinalIgnoreCase);
        if (!versions.TryGetValue(sourceId, out List<IndexedSetupVersion>? list))
        {
            list = [];
            versions[sourceId] = list;
        }

        list.Sort((a, b) => b.SourceLastWriteUtc.CompareTo(a.SourceLastWriteUtc));
        return list;
    }

    private SetupListItem Item(ISetupRepository repository, string id, IndexedSetupFile file)
    {
        GameSetupVehicle vehicle = file.VehicleDescriptor is { Length: > 0 } descriptor
            ? repository.DescribeVehicle(descriptor)
            : new GameSetupVehicle("Unknown car", null, null);
        SetupNameParts name = SetupNaming.Read(file.Name);
        SetupTag? tag = this._tags?.For(id);
        string track = file.Track ?? "";
        string trackName = track.Length > 0 ? repository.TrackName(track) : "No track";
        string game = this._provider.Descriptor.Id;
        return new SetupListItem(
            id,
            file.Name,
            track,
            trackName,
            GameTrackCatalog.CircuitId(game, trackName),
            GameTrackCatalog.CircuitName(game, trackName),
            GameTrackCatalog.LayoutLabel(game, trackName),
            vehicle.Car,
            vehicle.Class,
            vehicle.Season,
            file.LastWriteUtc,
            Math.Max(1, this.VersionsOf(file.Path).Count),
            tag is null ? name.Session : tag.Session,
            tag is null ? name.Style : tag.Style,
            name.Version,
            tag is not null,
            track.Length > 0 ? GameTrackCatalog.Country(game, trackName) : null);
    }

    /// <summary>
    /// Sprint's key for a setup file: a digest of where it is, so the renderer never handles
    /// a path and the key survives a restart.
    /// </summary>
    private static string IdOf(string sourceId)
    {
        byte[] digest = SHA256.HashData(Encoding.UTF8.GetBytes(sourceId.ToUpperInvariant()));
        return "file-" + Convert.ToHexStringLower(digest.AsSpan(0, 10));
    }
}
