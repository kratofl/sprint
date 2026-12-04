namespace Sprint.Desktop.Features.Setup;

/// <summary>
/// Where an exported setup may be saved (#190). Sprint never writes into the game's folder: a
/// setup file there is one the game loads, and changing what it loads is the driver's call, made
/// by copying the file in. The host asks this before a chosen file is written.
/// </summary>
public static class SetupExportDestination
{
    /// <summary>Why a path inside the game's folder is turned away.</summary>
    public const string InGameFolder = "Sprint never saves into the game's folder. Save the setup somewhere else, then copy it in yourself.";

    /// <summary>
    /// Why a setup file may not be saved at <paramref name="destination"/>, or null when it may.
    /// It may not inside any of <paramref name="gameFolders"/> (the install and the folder setups
    /// are read from; empty entries are ignored), nor at a path that is not a full one.
    /// </summary>
    public static string? Refusal(string destination, IEnumerable<string> gameFolders)
    {
        ArgumentNullException.ThrowIfNull(gameFolders);
        if (string.IsNullOrWhiteSpace(destination) || !Path.IsPathFullyQualified(destination))
        {
            return "Pick a folder to save the setup in.";
        }

        string target;
        try
        {
            target = Normalized(destination);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return "That is not a place a file can be saved.";
        }

        foreach (string folder in gameFolders)
        {
            if (string.IsNullOrWhiteSpace(folder) || !Path.IsPathFullyQualified(folder))
            {
                continue;
            }

            // Ignoring case refuses more than a case-sensitive disk would need, never less.
            string root = Normalized(folder);
            if (target.Equals(root, StringComparison.OrdinalIgnoreCase)
                || target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                return InGameFolder;
            }
        }

        return null;
    }

    /// <summary>The full path with "..", "." and separators resolved and no trailing separator.</summary>
    private static string Normalized(string path) =>
        Path.TrimEndingDirectorySeparator(Path.GetFullPath(path).Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
}
