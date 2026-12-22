using System.Text;
using Sprint.Desktop.Api.Games;

namespace Sprint.Games.LeMansUltimate.Setups;

/// <summary>
/// Le Mans Ultimate's stored setups (<c>UserData\player\Settings\&lt;Track&gt;\*.svm</c>) as
/// Sprint records. The sim's INI-like format stops here: callers see
/// <see cref="GameSetupSnapshot"/> only.
/// </summary>
/// <remarks>
/// Writes only what Setups asks for (a setup changed, made or imported in Sprint, one brought back
/// after a delete), each through a temporary file beside it so the game never reads half a file.
/// </remarks>
public sealed class LmuSetupRepository : ISetupRepository
{
    /// <summary>The setups folder relative to a Le Mans Ultimate install root.</summary>
    public static readonly string SetupsSubPath =
        Path.Combine("UserData", "player", "Settings");

    private readonly string _root;

    /// <param name="root">Directory holding the per-track setup folders. Need not exist yet.</param>
    public LmuSetupRepository(string root)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(root);
        this._root = root;
    }

    public string? WatchRoot => this._root;

    public string FileExtension => ".svm";

    public IReadOnlyList<GameSetupInfo> ListSetups()
    {
        if (!Directory.Exists(this._root))
        {
            // A driver who has never saved a setup has no folder, which is not an error.
            return [];
        }

        return
        [
            .. new DirectoryInfo(this._root)
                .EnumerateFiles("*.svm", SearchOption.AllDirectories)
                .OrderByDescending(file => file.LastWriteTimeUtc)
                .Select(file => new GameSetupInfo(
                    file.FullName,
                    Path.GetFileNameWithoutExtension(file.Name),
                    this.TrackOf(file),
                    file.LastWriteTimeUtc))
        ];
    }

    public GameSetupSnapshot? Read(GameSetupInfo setup)
    {
        ArgumentNullException.ThrowIfNull(setup);

        byte[] contents;
        try
        {
            // The id is this repository's own key and a path only to this repository, so an id
            // from anywhere else names no file here. Reading also races the sim writing the
            // file — one unreadable setup must never abort a scan.
            contents = File.ReadAllBytes(setup.Id);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return null;
        }

        // One read gives both the values and the bytes an export writes back, so the two always
        // describe the same save.
        return this.Parse(setup, contents);
    }

    public GameSetupSnapshot Parse(GameSetupInfo setup, byte[] contents)
    {
        ArgumentNullException.ThrowIfNull(setup);
        ArgumentNullException.ThrowIfNull(contents);

        // Decoded as File.ReadAllText would: UTF-8 unless a BOM says otherwise.
        using StreamReader reader = new(new MemoryStream(contents), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        LmuSetupFile file = LmuSetupFile.Parse(reader.ReadToEnd());
        return new GameSetupSnapshot(
            setup,
            file.VehicleClassSetting,
            [.. file.Entries.Select(entry => new GameSetupValue(entry.Section, entry.Key, entry.RawValue))],
            contents);
    }

    public byte[] Apply(byte[] contents, IReadOnlyList<GameSetupStep> steps)
    {
        ArgumentNullException.ThrowIfNull(contents);
        ArgumentNullException.ThrowIfNull(steps);

        // Edited as Latin-1, which maps every byte to one character and back, so each line not
        // changed stays byte for byte whatever the game wrote it in. A new display is put in as
        // the file's own encoding would hold it: UTF-8 when the file is valid UTF-8.
        Encoding display = IsUtf8(contents) ? Encoding.UTF8 : Encoding.Latin1;
        List<GameSetupStep> encoded = [.. steps.Select(step => step with { Display = Encoding.Latin1.GetString(display.GetBytes(step.Display)) })];
        return Encoding.Latin1.GetBytes(LmuSetupFile.Apply(Encoding.Latin1.GetString(contents), encoded));
    }

    public GameSetupInfo Write(string? track, string name, byte[] contents)
    {
        ArgumentNullException.ThrowIfNull(contents);

        string folder = track is null ? this._root : Path.Combine(this._root, FileName(track, nameof(track)));
        string path = Path.Combine(folder, FileName(name, nameof(name)) + this.FileExtension);
        Directory.CreateDirectory(folder);

        // Not "*.svm": the listing must never see the temporary file.
        string temporary = Path.Combine(folder, $"~sprint-{Guid.NewGuid():N}.tmp");
        try
        {
            File.WriteAllBytes(temporary, contents);
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            try
            {
                // Gone already after the move; after a failed write it is left over, and failing to
                // clear it must not hide why the write failed.
                File.Delete(temporary);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
            }
        }

        FileInfo written = new(path);
        return new GameSetupInfo(written.FullName, name, track, written.LastWriteTimeUtc);
    }

    public string? FileOf(string setupId)
    {
        string root = Path.GetFullPath(this._root).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string path;
        try
        {
            path = Path.GetFullPath(setupId);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return null;
        }

        return path.StartsWith(root, StringComparison.OrdinalIgnoreCase) && File.Exists(path) ? path : null;
    }

    public IReadOnlyList<string> Tracks() =>
        Directory.Exists(this._root)
            ? [.. new DirectoryInfo(this._root).EnumerateDirectories().Select(directory => directory.Name).Order(StringComparer.OrdinalIgnoreCase)]
            : [];

    public GameSetupReading? Describe(GameSetupValue value) => LmuSetupSheet.Describe(value);

    public GameSetupVehicle DescribeVehicle(string vehicleDescriptor) => LmuSetupSheet.DescribeVehicle(vehicleDescriptor);

    public string TrackName(string track) => LmuSetupSheet.TrackName(track);

    /// <summary>A file or folder name as given, or an <see cref="ArgumentException"/> for one that is none.</summary>
    private static string FileName(string name, string parameter)
    {
        if (string.IsNullOrWhiteSpace(name) || name != name.Trim() || name is "." or ".." || name.Length > 120
            || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) >= 0)
        {
            throw new ArgumentException($"'{name}' is no file name.", parameter);
        }

        return name;
    }

    private static bool IsUtf8(byte[] contents)
    {
        try
        {
            _ = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true).GetString(contents);
            return true;
        }
        catch (DecoderFallbackException)
        {
            return false;
        }
    }

    /// <summary>
    /// The track a setup is filed under: the sim keeps one folder per track under the settings
    /// root. Null for a file sitting directly in the root, which belongs to no track.
    /// </summary>
    private string? TrackOf(FileInfo file)
    {
        string relative = Path.GetRelativePath(this._root, file.DirectoryName ?? this._root);
        if (relative is "." or "")
        {
            return null;
        }

        // Only the folder directly under the root names the track; anything deeper is the
        // sim's own sub-structure and would name a folder no track is called.
        int separator = relative.IndexOfAny([Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar]);
        return separator < 0 ? relative : relative[..separator];
    }

    /// <summary>
    /// Where Le Mans Ultimate keeps its setups when the driver chose no install folder, whether
    /// or not anything is there yet (<see cref="LmuInstall.DefaultFolder"/>). An empty string
    /// on a platform with no Steam library.
    /// </summary>
    public static string DefaultSetupsPath()
    {
        string folder = LmuInstall.DefaultFolder();
        return folder.Length == 0 ? "" : Path.Combine(folder, SetupsSubPath);
    }
}
