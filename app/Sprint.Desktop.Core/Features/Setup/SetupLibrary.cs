using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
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
/// <param name="Category">What it is for (race or quali): the driver's tag, else what a Bealien name says; null when neither says. So are <paramref name="Conditions"/> and <paramref name="Style"/>.</param>
/// <param name="TaggedByDriver">Whether the category, conditions and style are the driver's tag rather than the name's.</param>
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
    SetupCategory? Category,
    SetupConditions? Conditions,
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

/// <summary>One value a version changed from the version before it, as the setup page reads them.</summary>
public sealed record SetupChange(string Label, string Group, string From, string To);

/// <summary>One version of a setup: what the file held from <paramref name="SavedAt"/> on.</summary>
/// <param name="IsCurrent">Whether the file holds this version now.</param>
/// <param name="BySprint">Whether Sprint wrote it (a change saved, a variant, an import) rather than the game.</param>
/// <param name="Changes">The first few values it changed from the version before it; empty for the first.</param>
/// <param name="ChangeCount">How many values it changed in all; null for the first version, which changed nothing.</param>
public sealed record SetupVersion(string Id, DateTimeOffset SavedAt, bool IsCurrent, bool BySprint, IReadOnlyList<SetupChange> Changes, int? ChangeCount);

/// <summary>How a setting reads at a step some setup for the same car has been saved at.</summary>
public sealed record SetupStepName(int Step, string Display);

/// <summary>Every step of one setting a setup for the same car has named, lowest first: what a stepper can say for a step this setup does not hold.</summary>
public sealed record SetupKnownSteps(string Section, string Key, IReadOnlyList<SetupStepName> Steps);

/// <summary>One version of a setup with every value the driver sets, and the setup's other versions.</summary>
/// <param name="File">The file's name in the game's folder ("Spa race.svm").</param>
/// <param name="Known">For each of its settings, the steps setups for this car have named.</param>
/// <param name="ExportUnavailable">Why this version cannot be exported, or null when it can (<see cref="SetupLibrary.ExportFile"/>).</param>
public sealed record SetupSheet(
    SetupListItem Setup,
    string VersionId,
    string File,
    IReadOnlyList<GameSetupReading> Readings,
    IReadOnlyList<SetupKnownSteps> Known,
    IReadOnlyList<SetupVersion> Versions,
    string? ExportUnavailable);

/// <summary>A setup version as a file to save where the driver picks: its suggested name and its bytes.</summary>
public sealed record SetupFile(string FileName, byte[] Contents);

/// <summary>
/// The setups the game stores, for the Setups pages. Each call looks at the game's folder
/// again, reads only the files that changed since the last look, and keeps every new content
/// as a version (<see cref="SetupCaptureService"/>), so a setup the game overwrote can still be
/// read as it was. Versions live in Sprint's own store.
/// <para>
/// Setups stay in step with the game's folder: what the driver changes, copies or imports in
/// Sprint is written there (<see cref="Save"/>, <see cref="NewVariant"/>, <see cref="Import"/>)
/// and kept as a version Sprint wrote. A delete is the desktop app's: it puts the file
/// <see cref="ForRecycling"/> names in the recycle bin, and <see cref="Restore"/> writes it back
/// from Sprint's last version of it.
/// </para>
/// <para>
/// What the last look found is kept in a <see cref="SetupIndex"/>, so after a restart only the
/// files the game changed meanwhile are read, and a version's values only when it is opened.
/// Without an index (the first start, or a lost one) the stored versions are read once to
/// rebuild it.
/// </para>
/// </summary>
public sealed partial class SetupLibrary
{
    /// <summary>Why a version captured before Sprint kept setup files cannot be exported.</summary>
    public const string NoOriginal = "Sprint kept this version's values but not its file, so it can't be exported.";

    /// <summary>Why a change made on a version the file no longer holds is not saved; the setup page says it too.</summary>
    public const string SavedSince = "The game saved this setup since you changed it here. Discard your changes to see its values.";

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

    /// <summary>The files put in the recycle bin this run, by list id, so Undo can write them back.</summary>
    private readonly Dictionary<string, IndexedSetupFile> _recycled = new(StringComparer.Ordinal);

    /// <summary>The files of the import under review, if one is: the one the dialog shows.</summary>
    private PendingImport? _import;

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

            List<GameSetupReading> readings = Readings(repository, shown);
            return new SetupSheet(
                this.Item(repository, id, file),
                shown.Id,
                file.Name + repository.FileExtension,
                readings,
                this.KnownSteps(repository, file, readings),
                this.VersionsWithChanges(repository, file, versions, shown),
                shown.Original is null ? NoOriginal : null);
        }
    }

    /// <summary>
    /// One version of setup <paramref name="id"/> as a file to export: the file as the game or
    /// Sprint wrote it, byte for byte; <paramref name="versionId"/> null for the one the game holds
    /// now. Null, with the reason, when there is no such setup or version, or Sprint has no original of it.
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
    /// Puts the driver's changed values into setup <paramref name="id"/>'s file in the game's
    /// folder, everything else in it as it was, and keeps the result as a version Sprint wrote.
    /// <paramref name="basedOn"/> is the version the changes were made on: refused, with the
    /// reason, when the file holds another one now (the game saved it since), when a step goes past
    /// <see cref="HighestStep"/>, and when the file cannot be read or written.
    /// </summary>
    public bool Save(string id, string basedOn, IReadOnlyList<GameSetupStep> steps, out string error)
    {
        lock (this._gate)
        {
            error = "";
            if (!this.TryCurrentFile(id, out ISetupRepository? repository, out IndexedSetupFile? file, out byte[]? contents, out SetupSnapshot? read, out error))
            {
                return false;
            }

            // The bytes just read are what the steps go into, so they must be that version too.
            if (!string.Equals(file.CurrentVersion, basedOn, StringComparison.Ordinal) || !string.Equals(read.Id, basedOn, StringComparison.Ordinal))
            {
                error = SavedSince;
                return false;
            }

            List<GameSetupReading> readings = Readings(repository, read);
            Dictionary<(string, string), SetupKnownSteps> known = this.KnownSteps(repository, file, readings)
                .ToDictionary(entry => (entry.Section.ToUpperInvariant(), entry.Key.ToUpperInvariant()));
            foreach (GameSetupStep step in steps)
            {
                (string, string) key = (step.Section.ToUpperInvariant(), step.Key.ToUpperInvariant());
                if (readings.FirstOrDefault(reading => (reading.Section.ToUpperInvariant(), reading.Key.ToUpperInvariant()) == key) is { Step: int at } setting
                    && known.TryGetValue(key, out SetupKnownSteps? named)
                    && step.Step > HighestStep(at, named.Steps))
                {
                    error = $"{setting.Label} cannot go more than one step past the highest any setup for this car was saved at.";
                    return false;
                }
            }

            byte[] edited;
            try
            {
                edited = repository.Apply(contents, steps);
            }
            catch (ArgumentException ex)
            {
                error = ex.Message;
                return false;
            }

            return this.WriteFile(repository, file.Track, file.Name, edited, out error) is not null;
        }
    }

    /// <summary>
    /// A copy of setup <paramref name="id"/>'s file as a new setup beside it, named after it and
    /// the variant ("Spa race Wet Esport"), tagged as that variant of its category. The new
    /// setup's id, or null with the reason.
    /// </summary>
    public string? NewVariant(string id, SetupConditions conditions, SetupStyle style, out string error)
    {
        lock (this._gate)
        {
            if (!this.TryCurrentFile(id, out ISetupRepository? repository, out IndexedSetupFile? file, out byte[]? contents, out _, out error))
            {
                return null;
            }

            SetupCategory? category = this.Item(repository, id, file).Category;
            string name = this.FreeName(file.Track, $"{file.Name} {conditions} {style}");
            if (this.WriteFile(repository, file.Track, name, contents, out error) is not { } created)
            {
                return null;
            }

            // The copy is the variant the driver asked for, whatever its name says.
            this._tags?.Set(created, new SetupTag(category, conditions, style));
            return created;
        }
    }

    /// <summary>
    /// The file setup <paramref name="id"/> is on this machine, for the desktop app to put in the
    /// recycle bin. Sprint keeps its versions, and remembers the file so <see cref="Restore"/> can
    /// write it back; a setup Sprint holds no copy of the file of is refused, since it could not.
    /// </summary>
    public string? ForRecycling(string id, out string error)
    {
        lock (this._gate)
        {
            if (!this.TryCurrentFile(id, out ISetupRepository? repository, out IndexedSetupFile? file, out _, out _, out error))
            {
                return null;
            }

            if (repository.FileOf(file.Path) is not { } path)
            {
                error = "That setup is no file Sprint can delete.";
                return null;
            }

            if (this._store.Load(file.CurrentVersion)?.Original is null)
            {
                error = "Sprint holds no copy of that setup's file, so it could not bring it back. Try again.";
                return null;
            }

            this._recycled[id] = file;
            return path;
        }
    }

    /// <summary>
    /// Writes setup <paramref name="id"/>, put in the recycle bin this run, back into the game's
    /// folder as Sprint last kept it (Undo). True as well when it is back already.
    /// </summary>
    public bool Restore(string id, out string error)
    {
        lock (this._gate)
        {
            error = "";
            if (this._provider.Setups is not { } repository)
            {
                error = "The game stores no setups Sprint can read.";
                return false;
            }

            this.Refresh(repository);
            if (this._files.ContainsKey(id))
            {
                this._recycled.Remove(id);
                return true;
            }

            if (!this._recycled.TryGetValue(id, out IndexedSetupFile? file) || this._store.Load(file.CurrentVersion)?.Original is not { } original)
            {
                error = "Sprint has nothing to bring back for that setup.";
                return false;
            }

            if (this.WriteFile(repository, file.Track, file.Name, original, out error) is null)
            {
                return false;
            }

            this._recycled.Remove(id);
            return true;
        }
    }

    /// <summary>
    /// Reads the setup files the driver is adding (<c>.svm</c> files, or a setup shop's zip of
    /// them) for the import dialog to review before anything is written: each with the track its
    /// folders or name point to, what its name says it is, and the tracks it would replace a
    /// setup of the same name at. A file that reads as no setup (no car, no values) is skipped.
    /// Kept until every file of it is written (<see cref="Import"/>) or the next review.
    /// </summary>
    public SetupImportReview? ReviewImport(IReadOnlyList<string> paths, out string error)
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
            (List<SetupImportCandidate> candidates, List<string> skipped) = SetupImportFiles.Read(paths, repository.FileExtension, this._log);
            List<(SetupImportCandidate Candidate, GameSetupSnapshot Parsed)> setups = [];
            foreach (SetupImportCandidate candidate in candidates)
            {
                GameSetupSnapshot parsed = repository.Parse(new GameSetupInfo(candidate.Key, candidate.Name, null, DateTimeOffset.UtcNow), candidate.Contents);
                if (parsed.VehicleDescriptor is not { Length: > 0 } || parsed.Values.Count == 0)
                {
                    skipped.Add($"{candidate.Name}{repository.FileExtension} is no setup");
                    continue;
                }

                setups.Add((candidate, parsed));
            }

            IReadOnlyList<string> tracks = repository.Tracks();
            this._import = new PendingImport(Guid.NewGuid().ToString("N"), [.. setups.Select(setup => setup.Candidate)]);
            return new SetupImportReview(
                this._import.Id,
                [.. setups.Select(setup => this.Reviewed(repository, setup.Candidate, setup.Parsed, tracks))],
                [.. tracks.Select(track => new SetupImportTrack(track, repository.TrackName(track)))],
                skipped);
        }
    }

    /// <summary>
    /// Writes the reviewed files the driver gave a track into the game's folder, each a version
    /// Sprint wrote; a file named as one already at that track replaces it, which stays a version.
    /// Two files of one name at one track are refused rather than one writing over the other. How
    /// many were written, or null with the reason when any was not ("4 of 6 setups added. Not
    /// added: …"): the review is then kept, so the driver can try again.
    /// </summary>
    public int? Import(string reviewId, IReadOnlyList<(string Key, string Track)> picks, out string error)
    {
        lock (this._gate)
        {
            error = "";
            if (this._provider.Setups is not { } repository)
            {
                error = "The game stores no setups Sprint can read.";
                return null;
            }

            if (this._import is not { } import || !string.Equals(import.Id, reviewId, StringComparison.Ordinal))
            {
                error = "Those files are no longer under review. Add them again.";
                return null;
            }

            IReadOnlyList<string> folders = repository.Tracks();
            this.Refresh(repository);
            int written = 0;
            List<string> failed = [];
            HashSet<(string Track, string Name)> added = [];
            foreach ((string key, string track) in picks)
            {
                if (import.Files.FirstOrDefault(candidate => candidate.Key == key) is not { } candidate)
                {
                    failed.Add("a file no longer under review");
                    continue;
                }

                string fileName = candidate.Name + repository.FileExtension;

                // Filed under the folder as the game spells it, whatever the case the driver's pick came in.
                if (folders.FirstOrDefault(folder => string.Equals(folder, track, StringComparison.OrdinalIgnoreCase)) is not { } folder)
                {
                    failed.Add($"{fileName}: the game has no track {track}");
                    continue;
                }

                if (!added.Add((folder.ToUpperInvariant(), candidate.Name.ToUpperInvariant())))
                {
                    failed.Add($"{fileName}: another file of that name goes to {repository.TrackName(folder)}");
                    continue;
                }

                // The setup it replaces keeps its file as a version first, as a save does.
                string? replaced = this._files
                    .Where(entry => string.Equals(entry.Value.Track, folder, StringComparison.OrdinalIgnoreCase) && string.Equals(entry.Value.Name, candidate.Name, StringComparison.OrdinalIgnoreCase))
                    .Select(entry => entry.Key)
                    .FirstOrDefault();
                if (replaced is not null && !this.TryCurrentFile(replaced, out _, out _, out _, out _, out string unread))
                {
                    failed.Add($"{fileName}: {unread}");
                    continue;
                }

                if (this.WriteFile(repository, folder, candidate.Name, candidate.Contents, out string reason) is null)
                {
                    failed.Add($"{fileName}: {reason}");
                    continue;
                }

                written++;
            }

            if (failed.Count == 0)
            {
                this._import = null;
                return written;
            }

            string notAdded = string.Join("; ", failed);
            error = written == 0 ? $"No setup was added. {notAdded}" : $"{written} of {picks.Count} setups added. Not added: {notAdded}";
            return null;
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

                versions.Add(new IndexedSetupVersion(current.Id, current.SourceId, current.SourceLastWriteUtc, current.Original is not null, BySprint: false));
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
                group => group.Select(snapshot => new IndexedSetupVersion(snapshot.Id, snapshot.SourceId, snapshot.SourceLastWriteUtc, snapshot.Original is not null, snapshot.BySprint)).ToList(),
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

    /// <summary>
    /// After a look: setup <paramref name="id"/>'s file, the bytes it holds now and the version
    /// those bytes are (<paramref name="read"/>, which can be newer than the look's when the game
    /// saved in between). The version the look found keeps those bytes if it has none yet and they
    /// are it, so it can be written back or exported. False with the reason when there is no such
    /// setup or its file cannot be read.
    /// </summary>
    private bool TryCurrentFile(
        string id,
        [NotNullWhen(true)] out ISetupRepository? repository,
        [NotNullWhen(true)] out IndexedSetupFile? file,
        [NotNullWhen(true)] out byte[]? contents,
        [NotNullWhen(true)] out SetupSnapshot? read,
        out string error)
    {
        error = "";
        file = null;
        contents = null;
        read = null;
        repository = this._provider.Setups;
        if (repository is null)
        {
            error = "The game stores no setups Sprint can read.";
            return false;
        }

        this.Refresh(repository);
        if (!this._files.TryGetValue(id, out file))
        {
            error = "That setup is no longer here.";
            return false;
        }

        if (repository.Read(new GameSetupInfo(file.Path, file.Name, file.Track, file.LastWriteUtc)) is not { Contents: { } bytes } snapshot)
        {
            error = "Sprint could not read that setup's file just now. Try again.";
            return false;
        }

        read = this._capture.Map(this._provider.Descriptor.Id, snapshot);

        // A version captured before Sprint kept files gets this one: the same values, so it is that version's file.
        if (read.Id == file.CurrentVersion
            && this._store.Load(file.CurrentVersion) is { Original: null } kept)
        {
            kept.Original = bytes;
            if (this._store.Save(kept))
            {
                List<IndexedSetupVersion> versions = this.VersionsOf(file.Path);
                int bare = versions.FindIndex(version => version.Id == kept.Id);
                if (bare >= 0)
                {
                    versions[bare] = versions[bare] with { HasOriginal = true };
                    this._indexStale = true;
                }
            }
        }

        contents = bytes;
        return true;
    }

    /// <summary>
    /// Writes a setup file into the game's folder and keeps what was written as a version Sprint
    /// wrote (unless Sprint already keeps that content). The id the file is listed under, or null
    /// with the reason.
    /// </summary>
    private string? WriteFile(ISetupRepository repository, string? track, string name, byte[] contents, out string error)
    {
        error = "";
        GameSetupInfo written;
        try
        {
            written = repository.Write(track, name, contents);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            this._log.Warn($"Could not write setup '{name}' into the game's setup folder", ex);
            error = $"Sprint could not write {name} into the game's setup folder: {ex.Message}";
            return null;
        }

        SetupSnapshot version = this._capture.Map(this._provider.Descriptor.Id, repository.Parse(written, contents));
        version.BySprint = true;
        List<IndexedSetupVersion> versions = this.VersionsOf(written.Id);
        if (!versions.Any(known => known.Id == version.Id))
        {
            if (!this._store.Save(version))
            {
                // Written all the same; the next look reads the file and keeps it as the game's.
                this._files.Remove(IdOf(written.Id));
                this._indexStale = true;
                this.Refresh(repository);
                return IdOf(written.Id);
            }

            versions.Add(new IndexedSetupVersion(version.Id, version.SourceId, version.SourceLastWriteUtc, HasOriginal: true, BySprint: true));
        }

        string id = IdOf(written.Id);
        this._files[id] = new IndexedSetupFile(written.Id, written.Name, written.Track, written.LastWriteUtc, version.Id, version.VehicleDescriptor);
        Interlocked.Increment(ref this._revision);
        this._indexStale = true;
        this.Refresh(repository);
        return id;
    }

    /// <summary><paramref name="wanted"/>, or with a number after it when a setup at that track already has that name.</summary>
    private string FreeName(string? track, string wanted)
    {
        HashSet<string> taken = new(
            this._files.Values.Where(file => string.Equals(file.Track, track, StringComparison.OrdinalIgnoreCase)).Select(file => file.Name),
            StringComparer.OrdinalIgnoreCase);
        string name = wanted;
        for (int number = 2; taken.Contains(name); number++)
        {
            name = $"{wanted} {number}";
        }

        return name;
    }

    private static List<GameSetupReading> Readings(ISetupRepository repository, SetupSnapshot version) =>
        [.. version.Values.Select(value => repository.Describe(new GameSetupValue(value.Section, value.Key, value.RawValue))).OfType<GameSetupReading>()];

    /// <summary>
    /// For each setting of <paramref name="readings"/>, the steps the setups for the same car have
    /// been saved at and how the game named them: this setup's own versions first (the language it
    /// was saved in), then the other setups as the game holds them now. A name Sprint made up for
    /// a step nobody had named yet ("P2 + 1") is no name.
    /// </summary>
    private List<SetupKnownSteps> KnownSteps(ISetupRepository repository, IndexedSetupFile file, List<GameSetupReading> readings)
    {
        string car = CarOf(repository, file);
        Dictionary<(string Section, string Key), SortedDictionary<int, string>> known = readings
            .Where(reading => reading.Step is not null)
            .Select(reading => (reading.Section.ToUpperInvariant(), reading.Key.ToUpperInvariant()))
            .Distinct()
            .ToDictionary(key => key, _ => new SortedDictionary<int, string>());
        IEnumerable<string> versionIds = this.VersionsOf(file.Path).Select(version => version.Id)
            .Concat(this._files.Values.Where(other => CarOf(repository, other) == car).Select(other => other.CurrentVersion))
            .Distinct(StringComparer.Ordinal);
        foreach (string versionId in versionIds)
        {
            if (this._store.Load(versionId) is not { } version)
            {
                continue;
            }

            foreach (GameSetupReading reading in Readings(repository, version))
            {
                if (reading.Step is int step
                    && known.TryGetValue((reading.Section.ToUpperInvariant(), reading.Key.ToUpperInvariant()), out SortedDictionary<int, string>? steps)
                    && !SprintStepName().IsMatch(reading.Display))
                {
                    steps.TryAdd(step, reading.Display);
                }
            }
        }

        return
        [
            .. readings
                .Where(reading => reading.Step is not null)
                .DistinctBy(reading => (reading.Section.ToUpperInvariant(), reading.Key.ToUpperInvariant()))
                .Select(reading => new SetupKnownSteps(
                    reading.Section,
                    reading.Key,
                    [.. known[(reading.Section.ToUpperInvariant(), reading.Key.ToUpperInvariant())].Select(entry => new SetupStepName(entry.Key, entry.Value))]))
        ];
    }

    /// <summary>
    /// The highest step a setting at <paramref name="current"/> may be saved at: one past the
    /// highest step a setup for the car was saved at (<paramref name="known"/>), since Sprint cannot
    /// tell where the game's range ends; never below where it is. The setup page's steppers stop
    /// there too (SetupsDomain.ts highestStep).
    /// </summary>
    public static int HighestStep(int current, IReadOnlyList<SetupStepName> known) =>
        Math.Max((known.Count > 0 ? known.Max(name => name.Step) : current) + 1, current);

    /// <summary>The car a file is for, as setups are grouped by it ("Porsche 963 Hypercar").</summary>
    private static string CarOf(ISetupRepository repository, IndexedSetupFile file) =>
        file.VehicleDescriptor is { Length: > 0 } descriptor && repository.DescribeVehicle(descriptor) is { } vehicle
            ? $"{vehicle.Car} {vehicle.Class}"
            : "";

    /// <summary>
    /// The versions, newest first as given, each with what it changed from the one before it: a
    /// value counts as changed when its step moved, or, without steps, its words.
    /// </summary>
    private List<SetupVersion> VersionsWithChanges(ISetupRepository repository, IndexedSetupFile file, List<IndexedSetupVersion> versions, SetupSnapshot shown)
    {
        List<SetupVersion> result = [];
        Dictionary<(string, string), GameSetupReading>? before = null;
        for (int index = versions.Count - 1; index >= 0; index--)
        {
            IndexedSetupVersion version = versions[index];
            SetupSnapshot? stored = version.Id == shown.Id ? shown : this._store.Load(version.Id);
            Dictionary<(string, string), GameSetupReading>? now = stored is null
                ? null
                : Readings(repository, stored).DistinctBy(reading => (reading.Section, reading.Key)).ToDictionary(reading => (reading.Section, reading.Key));
            List<SetupChange> changes = before is not null && now is not null ? Changes(before, now) : [];
            result.Add(new SetupVersion(
                version.Id,
                version.SourceLastWriteUtc,
                version.Id == file.CurrentVersion,
                version.BySprint,
                [.. changes.Take(3)],
                before is null || now is null ? null : changes.Count));
            before = now ?? before;
        }

        result.Reverse();
        return result;
    }

    /// <summary>The values <paramref name="now"/> holds differently from <paramref name="before"/>, in the order the file holds them.</summary>
    private static List<SetupChange> Changes(Dictionary<(string, string), GameSetupReading> before, Dictionary<(string, string), GameSetupReading> now)
    {
        List<SetupChange> changes = [];
        foreach (GameSetupReading reading in now.Values)
        {
            if (before.TryGetValue((reading.Section, reading.Key), out GameSetupReading? old)
                && (reading.Step is not null && old.Step is not null ? reading.Step != old.Step : reading.Display != old.Display))
            {
                changes.Add(new SetupChange(reading.Label, reading.Group, old.Display, reading.Display));
            }
        }

        return changes;
    }

    /// <summary>One file under review as the import dialog shows it.</summary>
    private SetupImportFile Reviewed(ISetupRepository repository, SetupImportCandidate candidate, GameSetupSnapshot read, IReadOnlyList<string> tracks)
    {
        SetupNameParts parts = SetupNaming.Read(candidate.Name);
        return new SetupImportFile(
            candidate.Key,
            candidate.Name + repository.FileExtension,
            candidate.Source,
            read.VehicleDescriptor is { Length: > 0 } descriptor ? repository.DescribeVehicle(descriptor).Car : null,
            SetupImportFiles.GuessTrack(candidate.Hints, tracks, repository.TrackName),
            parts.Category,
            parts.Conditions,
            parts.Style,
            [
                .. this._files.Values
                    .Where(file => string.Equals(file.Name, candidate.Name, StringComparison.OrdinalIgnoreCase))
                    .Select(file => file.Track)
                    .OfType<string>()
                    .Distinct(StringComparer.OrdinalIgnoreCase)
            ]);
    }

    /// <summary>A step name Sprint wrote for a step no setup had named: "P2 + 1", "−1.0 deg − 2".</summary>
    [GeneratedRegex(@"^.+ [+\u2212] \d+$")]
    private static partial Regex SprintStepName();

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
            tag is null ? name.Category : tag.Category,
            tag is null ? name.Conditions : tag.Conditions,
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
