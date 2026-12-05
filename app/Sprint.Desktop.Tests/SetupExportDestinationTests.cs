using Sprint.Desktop.Features.Setup;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// Where an exported setup may be saved (#190): anywhere the driver picks except the game's
/// folder, however the path is spelled. Paths only; nothing is written.
/// </summary>
public sealed class SetupExportDestinationTests
{
    private static readonly string Install = Path.Combine(Path.GetTempPath(), "Steam", "steamapps", "common", "Le Mans Ultimate");
    private static readonly string SetupsFolder = Path.Combine(Install, "UserData", "player", "Settings");

    /// <summary>A disk with no links on it.</summary>
    private static readonly Func<string, string?> NoLinks = _ => null;

    [Theory]
    [InlineData("UserData", "player", "Settings", "Spa", "Race.svm")]
    [InlineData("UserData", "Race.svm", "", "", "")]
    [InlineData("Race.svm", "", "", "", "")]
    public void Anywhere_inside_the_game_folder_is_turned_away(string a, string b, string c, string d, string e)
    {
        string destination = Path.Combine(Install, a, b, c, d, e);

        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(destination, [Install], NoLinks));
    }

    [Fact]
    public void Spelling_the_path_differently_does_not_get_into_the_game_folder()
    {
        string sideways = Path.Combine(Path.GetTempPath(), "Steam", "steamapps", "common", "Other", "..", "Le Mans Ultimate", "Race.svm");
        string shouting = Path.Combine(Install.ToUpperInvariant(), "Race.svm");

        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(sideways, [Install], NoLinks));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(shouting, [Install], NoLinks));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(Path.Combine(SetupsFolder, "Race.svm"), ["", SetupsFolder + Path.DirectorySeparatorChar], NoLinks));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(Install, [Install], NoLinks));
    }

    [Fact]
    public void Outside_the_game_folder_is_fine_even_beside_it()
    {
        string downloads = Path.Combine(Path.GetTempPath(), "Downloads", "Race.svm");
        string beside = Path.Combine(Install + " backup", "Race.svm");

        Assert.Null(SetupExportDestination.Refusal(downloads, [Install, SetupsFolder], NoLinks));
        Assert.Null(SetupExportDestination.Refusal(beside, [Install], NoLinks));
        // No game folder known (the game is not installed): only the path's own shape matters.
        Assert.Null(SetupExportDestination.Refusal(downloads, ["", "  "], NoLinks));
    }

    [Fact]
    public void A_game_folder_reached_through_a_link_is_compared_where_the_link_leads()
    {
        // The game's install is set as a path through a junction (Games -> SteamLibrary\steamapps\common); Electron
        // sends the destination as the disk resolves it, so it names the real folder.
        string games = Path.Combine(Path.GetTempPath(), "Games");
        string library = Path.Combine(Path.GetTempPath(), "SteamLibrary", "steamapps", "common");
        string throughLink = Path.Combine(games, "Le Mans Ultimate");
        Func<string, string?> linkTarget = path => string.Equals(path, games, StringComparison.OrdinalIgnoreCase) ? library : null;
        string realSetup = Path.Combine(library, "Le Mans Ultimate", "UserData", "player", "Settings", "Race.svm");

        Assert.Null(SetupExportDestination.Refusal(realSetup, [throughLink], NoLinks));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(realSetup, [throughLink], linkTarget));
        // A link deeper down is followed too, and a folder beside the link's target is still fine.
        Func<string, string?> settingsLink = path => string.Equals(path, Path.Combine(Install, "UserData"), StringComparison.OrdinalIgnoreCase) ? Path.Combine(library, "Data") : null;
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(Path.Combine(library, "Data", "player", "Settings", "Race.svm"), [SetupsFolder], settingsLink));
        Assert.Null(SetupExportDestination.Refusal(Path.Combine(library, "Data backup", "Race.svm"), [SetupsFolder], settingsLink));
    }

    [Fact]
    public void A_link_on_the_path_a_link_leads_to_is_followed_too()
    {
        // Games -> Mount\Games, and Mount itself -> Drive, so the write lands in Drive\Games.
        string games = Path.Combine(Path.GetTempPath(), "Games");
        string mount = Path.Combine(Path.GetTempPath(), "Mount");
        string drive = Path.Combine(Path.GetTempPath(), "Drive");
        Func<string, string?> linkTarget = path =>
            string.Equals(path, games, StringComparison.OrdinalIgnoreCase) ? Path.Combine(mount, "Games")
            : string.Equals(path, mount, StringComparison.OrdinalIgnoreCase) ? drive
            : null;
        string realSetup = Path.Combine(drive, "Games", "Le Mans Ultimate", "Race.svm");

        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(realSetup, [Path.Combine(games, "Le Mans Ultimate")], linkTarget));
        Assert.Null(SetupExportDestination.Refusal(Path.Combine(mount, "Games", "Race.svm"), [Path.Combine(games, "Le Mans Ultimate")], linkTarget));
    }

    [Fact]
    public void A_game_folder_whose_links_go_round_in_a_loop_refuses_every_destination()
    {
        string first = Path.Combine(Path.GetTempPath(), "LoopA");
        string second = Path.Combine(Path.GetTempPath(), "LoopB");
        Func<string, string?> loop = path =>
            string.Equals(path, first, StringComparison.OrdinalIgnoreCase) ? second
            : string.Equals(path, second, StringComparison.OrdinalIgnoreCase) ? first
            : null;
        string downloads = Path.Combine(Path.GetTempPath(), "Downloads", "Race.svm");

        Assert.NotNull(SetupExportDestination.Refusal(downloads, [Path.Combine(first, "Le Mans Ultimate")], loop));
    }

    [Theory]
    [InlineData("")]
    [InlineData("Race.svm")]
    [InlineData("Setups/Race.svm")]
    public void A_path_that_is_not_a_full_one_is_turned_away(string destination)
    {
        Assert.NotNull(SetupExportDestination.Refusal(destination, [Install], NoLinks));
    }
}
