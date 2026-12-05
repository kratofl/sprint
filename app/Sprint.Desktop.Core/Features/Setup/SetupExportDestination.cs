namespace Sprint.Desktop.Features.Setup;

/// <summary>
/// Where an exported setup may be saved (#190). Sprint never writes into the game's folder: a
/// setup file there is one the game loads, and changing what it loads is the driver's call, made
/// by copying the file in. The host asks this before a chosen file is written.
/// Paths are compared as the disk resolves them, since the write follows links: Electron sends the
/// destination with its folder resolved, and the game's folders are resolved here the same way.
/// </summary>
public static class SetupExportDestination
{
    /// <summary>Why a path inside the game's folder is turned away.</summary>
    public const string InGameFolder = "Sprint never saves into the game's folder. Save the setup somewhere else, then copy it in yourself.";

    /// <summary>How many links a game folder may lead through before it is taken for a loop and every destination refused.</summary>
    public const int MaxLinkHops = 40;

    /// <summary>
    /// Why a setup file may not be saved at <paramref name="destination"/>, or null when it may.
    /// It may not inside any of <paramref name="gameFolders"/> (the install and the folder setups
    /// are read from; empty entries are ignored), nor at a path that is not a full one.
    /// <paramref name="destination"/> comes already resolved. Each game folder is resolved through
    /// <paramref name="linkTarget"/>: for one full path, where that folder finally leads when it is
    /// a link (symlink, junction), or null when it is none. The host asks the disk. A game folder
    /// that leads through more than <see cref="MaxLinkHops"/> links refuses every destination.
    /// </summary>
    public static string? Refusal(string destination, IEnumerable<string> gameFolders, Func<string, string?> linkTarget)
    {
        ArgumentNullException.ThrowIfNull(gameFolders);
        ArgumentNullException.ThrowIfNull(linkTarget);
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

            if (Resolved(folder, linkTarget) is not { } root)
            {
                return "The game's folder leads through too many links to tell where it is. Save the setup somewhere else, then copy it in yourself.";
            }

            // Ignoring case refuses more than a case-sensitive disk would need, never less.
            if (target.Equals(root, StringComparison.OrdinalIgnoreCase)
                || target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                return InGameFolder;
            }
        }

        return null;
    }

    /// <summary>
    /// <paramref name="folder"/> as the write would reach it: walked from its root, the first folder
    /// on it that is a link replaced by where it leads, and the walk started again on the new path
    /// (whose own folders may be links too) until no folder on it is one. Null after
    /// <see cref="MaxLinkHops"/> replacements.
    /// </summary>
    private static string? Resolved(string folder, Func<string, string?> linkTarget)
    {
        string full = Normalized(folder);
        for (int hops = 0; hops <= MaxLinkHops; hops++)
        {
            if (FirstLinkFollowed(full, linkTarget) is not { } next)
            {
                return full;
            }

            full = next;
        }

        return null;
    }

    /// <summary><paramref name="full"/> with its first folder from the root that is a link replaced by where it leads; null when none is.</summary>
    private static string? FirstLinkFollowed(string full, Func<string, string?> linkTarget)
    {
        string walked = Path.GetPathRoot(full) ?? "";
        string[] parts = full[walked.Length..].Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries);
        for (int index = 0; index < parts.Length; index++)
        {
            walked = Path.Combine(walked, parts[index]);
            if (linkTarget(walked) is { } target && Path.IsPathFullyQualified(target))
            {
                return Normalized(Path.Join(target, string.Join(Path.DirectorySeparatorChar, parts[(index + 1)..])));
            }
        }

        return null;
    }

    /// <summary>The full path with "..", "." and separators resolved and no trailing separator.</summary>
    private static string Normalized(string path) =>
        Path.TrimEndingDirectorySeparator(Path.GetFullPath(path).Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
}
