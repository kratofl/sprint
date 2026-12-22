using System.Text.Json;
using System.Text.Json.Serialization;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.Setup;

/// <summary>One setup file as the last look found it: enough to list it without reading it.</summary>
/// <param name="Path">The repository's locator for the file (<see cref="Sprint.Desktop.Api.Games.GameSetupInfo.Id"/>).</param>
/// <param name="CurrentVersion">The id of the version the file held at <paramref name="LastWriteUtc"/>.</param>
/// <param name="VehicleDescriptor">The car/class string that version declares, for the list's car and class.</param>
public sealed record IndexedSetupFile(
    [property: JsonPropertyName("path")] string Path,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("track")] string? Track,
    [property: JsonPropertyName("lastWriteUtc")] DateTimeOffset LastWriteUtc,
    [property: JsonPropertyName("currentVersion")] string CurrentVersion,
    [property: JsonPropertyName("vehicle")] string? VehicleDescriptor);

/// <summary>One stored version of a setup file, without its values: those stay in its snapshot.</summary>
/// <param name="HasOriginal">Whether its snapshot keeps the file the game wrote (<see cref="SetupSnapshot.Original"/>), for export.</param>
/// <param name="BySprint">Whether Sprint wrote it into the game's folder (<see cref="SetupSnapshot.BySprint"/>).</param>
public sealed record IndexedSetupVersion(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("sourceId")] string SourceId,
    [property: JsonPropertyName("sourceLastWriteUtc")] DateTimeOffset SourceLastWriteUtc,
    [property: JsonPropertyName("hasOriginal")] bool HasOriginal,
    [property: JsonPropertyName("bySprint")] bool BySprint = false);

/// <summary>What <see cref="SetupIndex"/> keeps: every setup file of the last look and every stored version.</summary>
public sealed record SetupIndexContent(
    [property: JsonPropertyName("format")] int Format,
    [property: JsonPropertyName("files")] IReadOnlyList<IndexedSetupFile> Files,
    [property: JsonPropertyName("versions")] IReadOnlyList<IndexedSetupVersion> Versions);

/// <summary>
/// <see cref="SetupLibrary"/>'s index, one small file under the data folder, so a restart reads
/// only the setups the game changed since, and a setup's values only when it is opened: without
/// it the first look parses every setup file and every stored version.
/// <para>
/// A cache, not a record: everything in it can be read again from the game's folder and the
/// stored snapshots. So a file it cannot use (missing, unreadable, another format) is simply
/// rebuilt, and an older Sprint may overwrite a newer one's index without losing anything.
/// </para>
/// </summary>
public sealed class SetupIndex
{
    /// <summary>The layout this build writes; any other is rebuilt rather than read.</summary>
    public const int CurrentFormat = 1;

    // A file that parses but lacks a field fails to read (and so is rebuilt) instead of handing
    // the library nulls its non-nullable records promise never to hold.
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
    };

    private readonly string _path;
    private readonly ILog _log;

    public SetupIndex(string path, ILog? log = null)
    {
        this._path = path ?? throw new ArgumentNullException(nameof(path));
        this._log = log ?? NullLog.Instance;
    }

    /// <summary>The stored index, or null when there is none Sprint can use; the library rebuilds it then.</summary>
    public SetupIndexContent? Load()
    {
        if (!File.Exists(this._path))
        {
            return null;
        }

        try
        {
            SetupIndexContent? content = JsonSerializer.Deserialize<SetupIndexContent>(AtomicFile.ReadAllBytes(this._path), JsonOptions);
            if (content is { Format: CurrentFormat, Files: not null, Versions: not null })
            {
                return content;
            }

            this._log.Info($"Rebuilding the setup index at {this._path}: it is in another format");
            return null;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            this._log.Warn($"Rebuilding the setup index at {this._path}: it could not be read", ex);
            return null;
        }
    }

    /// <summary>Replaces the stored index. A failed write is only logged: the next start then reads more files.</summary>
    public void Save(SetupIndexContent content)
    {
        ArgumentNullException.ThrowIfNull(content);
        try
        {
            AtomicFile.Write(this._path, stream => JsonSerializer.Serialize(stream, content, JsonOptions));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            this._log.Warn($"Could not save the setup index at {this._path}", ex);
        }
    }
}
