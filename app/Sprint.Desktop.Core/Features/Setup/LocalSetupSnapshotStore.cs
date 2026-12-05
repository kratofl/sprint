using System.Text.Json;
using System.Text.Json.Serialization;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.Setup;

/// <summary>
/// Desktop-local <see cref="ISetupSnapshotStore"/>: one JSON file per captured version under
/// <c>%AppData%/Sprint/setup-snapshots/</c>. One file per snapshot keeps a capture proportional
/// to the setup that changed, and isolates a corrupt file to the version it holds.
/// </summary>
/// <remarks>
/// Sprint's own data directory, never the game's — capture reads the sim's folder and writes
/// only here.
/// </remarks>
public sealed class LocalSetupSnapshotStore : ISetupSnapshotStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() },
    };

    private readonly string _root;
    private readonly ILog _log;

    public LocalSetupSnapshotStore(string? dataRoot = null, ILog? log = null)
    {
        this._root = dataRoot ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Sprint",
            "setup-snapshots");
        this._log = log ?? NullLog.Instance;
        Directory.CreateDirectory(this._root);
    }

    public IReadOnlyList<SetupSnapshot> LoadAll()
    {
        List<SetupSnapshot> snapshots = new List<SetupSnapshot>();
        foreach (string file in Directory.EnumerateFiles(this._root, "*.json"))
        {
            if (this.Read(file) is { Id.Length: > 0 } snapshot)
            {
                snapshots.Add(snapshot);
            }
        }

        return snapshots;
    }

    public SetupSnapshot? Load(string id)
    {
        ArgumentException.ThrowIfNullOrEmpty(id);
        string path = this.PathOf(id);
        return File.Exists(path) && this.Read(path) is { } snapshot && snapshot.Id == id ? snapshot : null;
    }

    public bool Save(SetupSnapshot snapshot)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        if (string.IsNullOrEmpty(snapshot.Id))
        {
            throw new ArgumentException(
                "A setup snapshot must have an id before it can be saved.",
                nameof(snapshot));
        }

        string path = this.PathOf(snapshot.Id);
        try
        {
            AtomicFile.Write(path, stream => JsonSerializer.Serialize(stream, snapshot, JsonOptions));
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            this._log.Error($"Failed to persist setup snapshot at {path}", ex);
            return false;
        }
    }

    private string PathOf(string id) => Path.Combine(this._root, SafeFileName(id) + ".json");

    private SetupSnapshot? Read(string path)
    {
        try
        {
            using FileStream stream = File.OpenRead(path);
            return JsonSerializer.Deserialize<SetupSnapshot>(stream, JsonOptions);
        }
        catch (Exception ex) when (ex is JsonException or IOException)
        {
            // One unreadable file must not cost the driver the rest of the vault; skip it and
            // leave a breadcrumb.
            this._log.Warn($"Ignoring unreadable setup snapshot at {path}", ex);
            return null;
        }
    }

    // Ids are generated from content, but a synced id could carry separators.
    private static string SafeFileName(string id)
    {
        Span<char> buffer = stackalloc char[id.Length];
        for (int i = 0; i < id.Length; i++)
        {
            char c = id[i];
            buffer[i] = Array.IndexOf(Path.GetInvalidFileNameChars(), c) >= 0 ? '_' : c;
        }

        return new string(buffer);
    }
}
