namespace Sprint.Games;

/// <summary>
/// One car a game offers, as its telemetry names it: the raw class ("Hyper", "GT3", "LMP2_ELMS"),
/// the model with its make first ("Porsche 963") and, for a car a championship decides, the
/// championship ("ELMS 2026").
/// </summary>
public sealed record GameCar(string CarClass, string Model, string? Championship = null);

/// <summary>
/// Every car a game offers, so a plan can be made for a car not driven yet; the sibling of
/// <see cref="GameTrackCatalog"/> at the adapter boundary. Hand-kept: the game publishes no list.
/// <para>
/// The make must be spelled as the game's own model starts ("Aston Martin", "Mercedes-AMG"):
/// a car's name, and with it the lap-history bucket its laps are filed under, is its class and
/// make. A make spelled differently here would plan for a car whose laps never join.
/// </para>
/// </summary>
public static class GameCarCatalog
{
    private static readonly IReadOnlyList<GameCar> LeMansUltimateCars =
    [
        new("Hyper", "Alpine A424"),
        new("Hyper", "Aston Martin Valkyrie AMR-LMH"),
        new("Hyper", "BMW M Hybrid V8"),
        new("Hyper", "Cadillac V-Series.R"),
        new("Hyper", "Ferrari 499P"),
        new("Hyper", "Genesis GMR-001"),
        new("Hyper", "Glickenhaus SCG 007 LMH"),
        new("Hyper", "Isotta Fraschini Tipo6-C"),
        new("Hyper", "Lamborghini SC63"),
        new("Hyper", "Peugeot 9x8"),
        new("Hyper", "Porsche 963"),
        new("Hyper", "Toyota GR010 Hybrid"),
        new("Hyper", "Vanwall Vandervell 680"),
        new("LMP2", "Oreca 07", "WEC 2026"),
        new("LMP2_ELMS", "Oreca 07", "ELMS 2026"),
        new("LMP3", "Ligier JS P325"),
        new("LMP3", "Ginetta G61-LT-P3 Evo"),
        new("LMP3", "Duqueine D09"),
        new("Innovative", "Chevrolet Camaro ZL1"),
        new("GT3", "Aston Martin Vantage AMR LMGT3"),
        new("GT3", "BMW M4 LMGT3"),
        new("GT3", "Corvette Z06 LMGT3.R"),
        new("GT3", "Ferrari 296 LMGT3"),
        new("GT3", "Ford Mustang LMGT3"),
        new("GT3", "Lamborghini Huracan LMGT3 Evo2"),
        new("GT3", "Lexus RC F LMGT3"),
        new("GT3", "McLaren 720S LMGT3 Evo"),
        new("GT3", "Mercedes-AMG LMGT3"),
        new("GT3", "Porsche 911 GT3 R LMGT3"),
        new("GTE", "Aston Martin Vantage AMR"),
        new("GTE", "Corvette C8.R"),
        new("GTE", "Ferrari 488 GTE Evo"),
        new("GTE", "Porsche 911 RSR-19"),
    ];

    /// <summary>The cars <paramref name="game"/> offers, by class; none for a game the catalog does not know.</summary>
    public static IReadOnlyList<GameCar> Cars(string? game) => GameNames.IsLeMansUltimate(game) ? LeMansUltimateCars : [];
}
