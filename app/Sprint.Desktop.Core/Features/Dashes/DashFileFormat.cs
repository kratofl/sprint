using System.Text.Json;
using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.Dashes;

/// <summary>A dash file this Sprint cannot read: written in a newer format, by <see cref="SavedBy"/> (null when it did not say).</summary>
public sealed record IncompatibleDash(string Id, string Name, string? SavedBy);

/// <summary>
/// The dash file format. Every dash this Sprint writes carries it (<see cref="DashLayout.Format"/>)
/// with the version that wrote it (<see cref="DashLayout.SavedBy"/>). Raise <see cref="Current"/>
/// when a file written now could not be read by an older Sprint. A Sprint that finds a higher format
/// leaves the file alone and says which Sprint saved it (<see cref="TooNew"/>), instead of dropping
/// or overwriting it. Files from before formats were written read as format 1.
/// </summary>
public static class DashFileFormat
{
    /// <summary>2: a dash's versions keep only their changes (<see cref="DashVariantDiff"/>).</summary>
    public const int Current = 2;

    /// <summary>Marks <paramref name="layout"/> as written in this format by this Sprint.</summary>
    public static void Stamp(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        layout.Format = Current;
        layout.SavedBy = BuildInfo.Version;
    }

    /// <summary>
    /// The dash in <paramref name="root"/> when its format is newer than this Sprint reads; null when
    /// it is not (or says no format). <paramref name="fallbackId"/> names it when the file does not.
    /// </summary>
    public static IncompatibleDash? TooNew(JsonElement root, string fallbackId)
    {
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("format", out JsonElement format)
            || format.ValueKind != JsonValueKind.Number
            || !format.TryGetInt32(out int number)
            || number <= Current)
        {
            return null;
        }

        string? Text(string name) => root.TryGetProperty(name, out JsonElement value) && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString() : null;
        return new IncompatibleDash(Text("id") ?? fallbackId, Text("name") ?? fallbackId, Text("savedBy"));
    }

    /// <summary>What the driver reads about a dash this Sprint cannot open: the Sprint to update to, when the file names it.</summary>
    public static string UpdateHint(IncompatibleDash dash)
    {
        ArgumentNullException.ThrowIfNull(dash);
        return dash.SavedBy is { } version
            ? $"\"{dash.Name}\" was saved by Sprint {version}. Update Sprint to {version} or newer to open it."
            : $"\"{dash.Name}\" was saved by a newer Sprint. Update Sprint to open it.";
    }
}

/// <summary>A dash file imported (<see cref="Dash"/>, as added) or turned away (<see cref="Error"/>, what the driver reads).</summary>
public sealed record DashImportResult(DashLayout? Dash, string? Error);
