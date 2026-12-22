using System.Text.RegularExpressions;

namespace Sprint.Desktop.Features.Setup;

/// <summary>What a setup is made for: the race or qualifying. The Setups list groups by it.</summary>
public enum SetupCategory
{
    Race,
    Quali,
}

/// <summary>The track it is made for: dry or wet.</summary>
public enum SetupConditions
{
    Dry,
    Wet,
}

/// <summary>How it is set up to drive: on the edge (esport) or forgiving (safe).</summary>
public enum SetupStyle
{
    Esport,
    Safe,
}

/// <summary>What a setup's name says about it. Every part is null when the name does not say.</summary>
public sealed record SetupNameParts(SetupCategory? Category, SetupConditions? Conditions, SetupStyle? Style, string? Version);

/// <summary>
/// Reads what a Bealien setup's name says: <c>bA2_963_BAHE_E_Q_V2_0_0</c> is a dry esport
/// (<c>E</c>; <c>S</c> a dry safe one, <c>W</c> a wet one) quali (<c>Q</c>; <c>R</c> race) setup,
/// version 2.0.0. Only names starting with <c>bA</c> are read: in a name of the driver's own
/// ("Race v3", "Wet test") a word is a guess, so those are tagged by hand (<see cref="SetupTags"/>).
/// </summary>
public static partial class SetupNaming
{
    private static readonly Dictionary<string, SetupCategory> Categories = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Q"] = SetupCategory.Quali,
        ["Quali"] = SetupCategory.Quali,
        ["Qualy"] = SetupCategory.Quali,
        ["Qualifying"] = SetupCategory.Quali,
        ["R"] = SetupCategory.Race,
        ["Race"] = SetupCategory.Race,
    };

    private static readonly Dictionary<string, SetupStyle> Styles = new(StringComparer.OrdinalIgnoreCase)
    {
        ["E"] = SetupStyle.Esport,
        ["Esport"] = SetupStyle.Esport,
        ["S"] = SetupStyle.Safe,
        ["Safe"] = SetupStyle.Safe,
    };

    private static readonly Dictionary<string, SetupConditions> Conditions = new(StringComparer.OrdinalIgnoreCase)
    {
        ["W"] = SetupConditions.Wet,
        ["Wet"] = SetupConditions.Wet,
        ["Rain"] = SetupConditions.Wet,
        ["Dry"] = SetupConditions.Dry,
    };

    /// <summary>
    /// The parts a name states. Words are read from the end, where the codes sit, so a car's
    /// own letters earlier in the name ("911_GT3_R") do not count when a code follows them. A
    /// shop's esport or safe setup is a dry one unless the name says wet.
    /// </summary>
    public static SetupNameParts Read(string name)
    {
        if (!name.StartsWith("bA", StringComparison.Ordinal))
        {
            return new SetupNameParts(null, null, null, null);
        }

        Match version = VersionPattern().Match(name);
        string rest = version.Success ? name[..version.Index] : name;
        string[] words = WordSeparator().Split(rest);
        string? number = version.Success ? version.Groups[1].Value.Replace('_', '.') : null;

        // Older shop names put the version straight after the session letter: "..._S_R06".
        if (!version.Success && SessionVersionPattern().Match(words[^1]) is { Success: true } joined)
        {
            words[^1] = joined.Groups[1].Value;
            number = int.Parse(joined.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture).ToString(System.Globalization.CultureInfo.InvariantCulture);
        }

        SetupCategory? category = null;
        SetupConditions? conditions = null;
        SetupStyle? style = null;
        for (int index = words.Length - 1; index >= 0; index--)
        {
            if (category is null && Categories.TryGetValue(words[index], out SetupCategory named))
            {
                category = named;
            }
            else if (style is null && conditions is null && Styles.TryGetValue(words[index], out SetupStyle styled))
            {
                style = styled;
            }
            else if (conditions is null && Conditions.TryGetValue(words[index], out SetupConditions wet))
            {
                conditions = wet;
            }
        }

        return new SetupNameParts(category, conditions ?? (style is null ? null : SetupConditions.Dry), style, number);
    }

    /// <summary>A trailing version: "V2_0_0", "v3", " v1.2".</summary>
    [GeneratedRegex(@"[_\s-]?[Vv](\d+(?:[_.]\d+)*)$")]
    private static partial Regex VersionPattern();

    /// <summary>A session letter with the version joined on: "R06", "Q5".</summary>
    [GeneratedRegex(@"^([QqRr])(\d+)$")]
    private static partial Regex SessionVersionPattern();

    [GeneratedRegex(@"[_\s\-.]+")]
    private static partial Regex WordSeparator();
}
