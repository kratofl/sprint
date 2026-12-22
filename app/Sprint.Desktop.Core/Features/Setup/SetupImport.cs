using System.IO.Compression;
using System.Text.RegularExpressions;
using Sprint.Desktop.Features.Diagnostics;

namespace Sprint.Desktop.Features.Setup;

/// <summary>One file the driver is adding, as the import dialog reviews it.</summary>
/// <param name="Key">Which file of the review it is: what <see cref="SetupLibrary.Import"/> is told the driver's track for.</param>
/// <param name="FileName">Its name as it will be in the game's folder ("bA2_963_SPA_E_R_V3.svm").</param>
/// <param name="Source">The zip it came in, or null for a file of its own.</param>
/// <param name="Car">The car it is for, when it says.</param>
/// <param name="Track">The track its folders or name point to, or null when neither does: the driver picks one.</param>
/// <param name="ReplacesAt">The tracks a setup of the same name is at already: there it becomes that setup's new version.</param>
public sealed record SetupImportFile(
    string Key,
    string FileName,
    string? Source,
    string? Car,
    string? Track,
    SetupCategory? Category,
    SetupConditions? Conditions,
    SetupStyle? Style,
    IReadOnlyList<string> ReplacesAt);

/// <summary>A track a setup can be filed under: the game's folder name and how the driver says it.</summary>
public sealed record SetupImportTrack(string Track, string Name);

/// <summary>What the import dialog shows: the files, the tracks to pick from and what was no setup.</summary>
/// <param name="Skipped">Why a file the driver gave is not among <paramref name="Files"/> ("notes.txt is no setup file").</param>
public sealed record SetupImportReview(string Id, IReadOnlyList<SetupImportFile> Files, IReadOnlyList<SetupImportTrack> Tracks, IReadOnlyList<string> Skipped);

/// <summary>A file read for an import: its name without the extension, its bytes, and the names around it that may say its track.</summary>
/// <param name="Hints">Folder and file names, nearest first: the zip's folders over it or the folder it was dropped from, then its own name's words, then the zip's name and its words.</param>
public sealed record SetupImportCandidate(string Key, string Name, string? Source, IReadOnlyList<string> Hints, byte[] Contents);

/// <summary>The files of the import under review.</summary>
internal sealed record PendingImport(string Id, IReadOnlyList<SetupImportCandidate> Files);

/// <summary>
/// Reads the files a driver adds on the Setups page: setup files of their own, or a setup shop's
/// zip of them, which this unpacks in memory. Nothing is written here.
/// </summary>
public static partial class SetupImportFiles
{
    /// <summary>Far above any setup (a few KB): a larger file is no setup.</summary>
    private const long MaxFileBytes = 1024 * 1024;

    /// <summary>More than any setup shop's pack holds.</summary>
    private const int MaxFiles = 500;

    /// <summary>All the setups of one review together: far above any pack, and a cap on what a zip may unpack to.</summary>
    private const long MaxTotalBytes = 32 * 1024 * 1024;

    /// <summary>The setup files in <paramref name="paths"/> (each a setup file or a zip), and why any other path is not one.</summary>
    public static (List<SetupImportCandidate> Files, List<string> Skipped) Read(IReadOnlyList<string> paths, string extension, ILog log)
    {
        List<SetupImportCandidate> files = [];
        List<string> skipped = [];
        long total = 0;
        foreach (string path in paths)
        {
            string fileName = Path.GetFileName(path);
            try
            {
                if (string.Equals(Path.GetExtension(path), ".zip", StringComparison.OrdinalIgnoreCase))
                {
                    total = ReadZip(path, extension, files, skipped, total);
                }
                else if (string.Equals(Path.GetExtension(path), extension, StringComparison.OrdinalIgnoreCase) && files.Count < MaxFiles)
                {
                    long length = new FileInfo(path).Length;
                    if (length > MaxFileBytes)
                    {
                        skipped.Add($"{fileName} is too large to be a setup");
                        continue;
                    }

                    if (total + length > MaxTotalBytes)
                    {
                        skipped.Add($"{fileName} is past what one import can add");
                        continue;
                    }

                    byte[] contents = File.ReadAllBytes(path);
                    total += contents.Length;
                    string name = Path.GetFileNameWithoutExtension(path);
                    string? folder = Path.GetFileName(Path.GetDirectoryName(path));
                    files.Add(new SetupImportCandidate(
                        files.Count.ToString(System.Globalization.CultureInfo.InvariantCulture),
                        name,
                        null,
                        [.. new[] { folder }.OfType<string>(), .. Words(name)],
                        contents));
                }
                else
                {
                    skipped.Add($"{fileName} is no setup file");
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or ArgumentException or NotSupportedException)
            {
                log.Warn($"Could not read '{path}' for a setup import", ex);
                skipped.Add($"{fileName} could not be read");
            }
        }

        return (files, skipped);
    }

    /// <summary>
    /// The track <paramref name="hints"/> name first: a folder the game files setups under, matched
    /// by its letters alone ("SPA" is "Spa", "Le Mans" is "Lemans"), by its own name or by how the
    /// driver says it. Null when none does.
    /// </summary>
    public static string? GuessTrack(IReadOnlyList<string> hints, IReadOnlyList<string> tracks, Func<string, string> trackName)
    {
        foreach (string hint in hints)
        {
            string letters = Letters(hint);
            if (letters.Length < 3)
            {
                continue;
            }

            if (tracks.FirstOrDefault(track => Letters(track) == letters || Letters(trackName(track)) == letters) is { } track)
            {
                return track;
            }
        }

        return null;
    }

    /// <summary>
    /// Adds the setup files in the zip at <paramref name="path"/>. macOS's resource forks
    /// (<c>__MACOSX/</c>, <c>._name</c>) are left out. An entry is read only up to
    /// <see cref="MaxFileBytes"/>, whatever size the zip claims for it. Returns the bytes read so
    /// far in the review, from <paramref name="total"/>.
    /// </summary>
    private static long ReadZip(string path, string extension, List<SetupImportCandidate> files, List<string> skipped, long total)
    {
        string zipName = Path.GetFileNameWithoutExtension(path);
        using ZipArchive zip = ZipFile.OpenRead(path);
        foreach (ZipArchiveEntry entry in zip.Entries)
        {
            string[] parts = entry.FullName.Split(['/', '\\'], StringSplitOptions.RemoveEmptyEntries);
            if (!entry.Name.EndsWith(extension, StringComparison.OrdinalIgnoreCase)
                || entry.Name.StartsWith("._", StringComparison.Ordinal)
                || parts.Contains("__MACOSX", StringComparer.OrdinalIgnoreCase)
                || files.Count >= MaxFiles)
            {
                continue;
            }

            using Stream stream = entry.Open();
            byte[]? contents = ReadAtMost(stream, MaxFileBytes);
            if (contents is null)
            {
                skipped.Add($"{entry.Name} is too large to be a setup");
                continue;
            }

            if (total + contents.Length > MaxTotalBytes)
            {
                skipped.Add($"{entry.Name} is past what one import can add");
                continue;
            }

            total += contents.Length;
            string name = Path.GetFileNameWithoutExtension(entry.Name);
            string[] folders = parts[..^1];

            // The file's own name says more about its track than the pack's.
            files.Add(new SetupImportCandidate(
                files.Count.ToString(System.Globalization.CultureInfo.InvariantCulture),
                name,
                Path.GetFileName(path),
                [.. Enumerable.Reverse(folders), .. Words(name), zipName, .. Words(zipName)],
                contents));
        }

        return total;
    }

    /// <summary>The rest of <paramref name="stream"/>, or null when it holds more than <paramref name="limit"/> bytes.</summary>
    private static byte[]? ReadAtMost(Stream stream, long limit)
    {
        using MemoryStream contents = new();
        byte[] buffer = new byte[81920];
        int count;
        while ((count = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (contents.Length + count > limit)
            {
                return null;
            }

            contents.Write(buffer, 0, count);
        }

        return contents.ToArray();
    }

    private static string[] Words(string name) => WordSeparator().Split(name);

    private static string Letters(string name) => string.Concat(name.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant));

    [GeneratedRegex(@"[_\s\-.]+")]
    private static partial Regex WordSeparator();
}
