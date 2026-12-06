using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// The New plan dialog's car and track tiles: every car and track the game offers, driven or not,
/// joined with the driver's laps under the names those laps are filed under, and the last pairings.
/// </summary>
public sealed class PlanPickerTests
{
    private const string Lmu = "LeMansUltimate";

    [Fact]
    public void EveryCarTheGameOffersIsOfferedDrivenOnesFirstWithTheirLaps()
    {
        PlanPicker picker = PlanPicker.For(Lmu, [Drive("Hypercar Porsche", "Circuit de Spa-Francorchamps", laps: 4)], PlanContext.Empty);

        PlanPickerCar first = picker.Cars[0];
        Assert.Equal(("Hypercar Porsche", 4, "HYP", "Porsche"), (first.Name, first.Laps, first.Marks.ClassTag, first.Marks.Make));
        // Not driven yet, still offered, under the name its laps will be filed under.
        PlanPickerCar ferrari = Assert.Single(picker.Cars, car => car.Name == "Hypercar Ferrari");
        Assert.Equal((0, "Ferrari 499P"), (ferrari.Laps, ferrari.Marks.Car));
        // LMP2 is one car in two championships.
        Assert.Contains(picker.Cars, car => car.Name == "LMP2 ELMS" && car.Marks.ClassTag == "LMP2 ELMS");
        Assert.Contains(picker.Cars, car => car.Name == "LMP2 WEC" && car.Marks.ClassTag == "LMP2");
        Assert.Equal(picker.Cars.Count, picker.Cars.Select(car => car.Name).Distinct().Count());
    }

    [Fact]
    public void ADrivenLayoutIsOfferedUnderTheNameItsLapsCarryAndATrackTheCatalogLacksAsRecorded()
    {
        PlanPicker picker = PlanPicker.For(
            Lmu,
            [Drive("Hypercar Porsche", "Spa", laps: 3), Drive("Hypercar Porsche", "Some Test Track", laps: 2)],
            PlanContext.Empty);

        // Spa's Grand Prix layout under the spelling its laps were recorded with; the Endurance
        // layout, never driven, under the game's own name.
        PlanPickerTrack spa = picker.Tracks[0];
        Assert.Equal(("Spa", "spa", "Grand Prix", "BE", 3), (spa.Track, spa.CircuitId, spa.Layout, spa.Country, spa.Laps));
        Assert.Contains(picker.Tracks, track => track.Track == "Circuit de Spa-Francorchamps Endurance" && track.Laps == 0);
        Assert.DoesNotContain(picker.Tracks, track => track.Track == "Circuit de Spa-Francorchamps");
        PlanPickerTrack unknown = Assert.Single(picker.Tracks, track => track.Track == "Some Test Track");
        Assert.Equal(("Some Test Track", (string?)null, 2), (unknown.Circuit, unknown.Country, unknown.Laps));
        Assert.Contains(picker.Tracks, track => track.CircuitId == "fuji" && track.Laps == 0);
    }

    [Fact]
    public void TheSessionAboutToBeDrivenIsOfferedBeforeItHasALap()
    {
        PlanPicker picker = PlanPicker.For(Lmu, [], new PlanContext(Lmu, "Hypercar Prototype X", "Brand New Ring"));

        Assert.Contains(picker.Cars, car => car.Name == "Hypercar Prototype X");
        Assert.Contains(picker.Tracks, track => track.Track == "Brand New Ring");
    }

    [Fact]
    public void RecentIsTheLastThreePairingsNewestFirst()
    {
        DateTimeOffset day = new(2026, 12, 1, 20, 0, 0, TimeSpan.Zero);
        PlanPicker picker = PlanPicker.For(
            Lmu,
            [
                Drive("Hypercar Porsche", "Spa", laps: 1, at: day),
                Drive("LMP2 ELMS", "Fuji Speedway", laps: 1, at: day.AddDays(2)),
                Drive("Hypercar Porsche", "Spa", laps: 1, at: day.AddDays(3)),
                Drive("LMGT3 Porsche", "Monza", laps: 1, at: day.AddDays(1)),
                Drive("LMGT3 BMW", "Sebring", laps: 1, at: day.AddDays(-5)),
            ],
            PlanContext.Empty);

        Assert.Equal(
            [new("Hypercar Porsche", "Spa"), new("LMP2 ELMS", "Fuji Speedway"), new PlanPickerPair("LMGT3 Porsche", "Monza")],
            picker.Recent);
    }

    private static LapHistorySession Drive(string car, string track, int laps, DateTimeOffset at = default) => new()
    {
        Id = Guid.NewGuid().ToString("N"),
        StartedAt = at,
        Context = new LapHistoryContext { Game = Lmu, CarModel = car, TrackCourse = track },
        Laps = [.. Enumerable.Range(0, laps).Select(_ => new LapHistoryRecord { IsValid = true, LapTimeSeconds = 130 })],
    };
}
