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

    [Theory]
    [InlineData("UserData", "player", "Settings", "Spa", "Race.svm")]
    [InlineData("UserData", "Race.svm", "", "", "")]
    [InlineData("Race.svm", "", "", "", "")]
    public void Anywhere_inside_the_game_folder_is_turned_away(string a, string b, string c, string d, string e)
    {
        string destination = Path.Combine(Install, a, b, c, d, e);

        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(destination, [Install]));
    }

    [Fact]
    public void Spelling_the_path_differently_does_not_get_into_the_game_folder()
    {
        string sideways = Path.Combine(Path.GetTempPath(), "Steam", "steamapps", "common", "Other", "..", "Le Mans Ultimate", "Race.svm");
        string shouting = Path.Combine(Install.ToUpperInvariant(), "Race.svm");

        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(sideways, [Install]));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(shouting, [Install]));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(Path.Combine(SetupsFolder, "Race.svm"), ["", SetupsFolder + Path.DirectorySeparatorChar]));
        Assert.Equal(SetupExportDestination.InGameFolder, SetupExportDestination.Refusal(Install, [Install]));
    }

    [Fact]
    public void Outside_the_game_folder_is_fine_even_beside_it()
    {
        string downloads = Path.Combine(Path.GetTempPath(), "Downloads", "Race.svm");
        string beside = Path.Combine(Install + " backup", "Race.svm");

        Assert.Null(SetupExportDestination.Refusal(downloads, [Install, SetupsFolder]));
        Assert.Null(SetupExportDestination.Refusal(beside, [Install]));
        // No game folder known (the game is not installed): only the path's own shape matters.
        Assert.Null(SetupExportDestination.Refusal(downloads, ["", "  "]));
    }

    [Theory]
    [InlineData("")]
    [InlineData("Race.svm")]
    [InlineData("Setups/Race.svm")]
    public void A_path_that_is_not_a_full_one_is_turned_away(string destination)
    {
        Assert.NotNull(SetupExportDestination.Refusal(destination, [Install]));
    }
}
