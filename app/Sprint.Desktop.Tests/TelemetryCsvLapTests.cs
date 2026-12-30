using System.Globalization;
using System.Text;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Desktop.Features.Sharing;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// A lap from a telemetry CSV as Bealien exports it: read as it is, then filed as the car and track
/// the driver says it was, since the file names neither.
/// </summary>
public sealed class TelemetryCsvLapTests
{
    private const string Header = "distance [m],L5 time [ms],L5 speed [m/s],L5 throttle,L5 brake,L5 steering,L5 gear,L5 tcActive,L5 absActive";
    private const double WatkinsGlen = 5454.9;
    private static readonly DateTimeOffset Now = new(2026, 12, 30, 12, 0, 0, TimeSpan.Zero);
    private static readonly IReadOnlyList<PlanPickerTrack> Tracks = PlanPicker.For(PlanPicker.DefaultGame, [], PlanContext.Empty).Tracks;

    [Fact]
    public void ALapBecomesASharedLapInSprintsUnits()
    {
        TelemetryCsvLap csv = Read(Lap());
        PlanPickerTrack track = Assert.IsType<PlanPickerTrack>(csv.SuggestTrack(Tracks));

        SharedLap lap = Assert.IsType<SharedLap>(csv.ToSharedLap(track, "LMP2 ELMS", " Ada ", Now).Lap);

        Assert.Equal("Watkins Glen International", lap.Context.TrackCourse);
        Assert.Equal(WatkinsGlen, lap.Context.TrackLengthMeters);
        Assert.Equal(("LMP2 ELMS", "LMP2_ELMS", "Oreca 07"), (lap.Context.CarModel, lap.Context.CarClass, lap.Context.CarType));
        Assert.Equal((5, "Ada"), (lap.LapNumber, lap.Attribution));
        // 50 m/s all the way, and the last 4.9 m to the line that the rows leave out.
        Assert.Equal(WatkinsGlen / 50, lap.LapTimeSeconds, 3);
        Assert.Equal(180, Value(lap, LapTraceChannels.SpeedKph, 0.5), 3);
        Assert.Equal(0.25, Value(lap, LapTraceChannels.Throttle, 0.5), 3);
        Assert.Equal(0.75, Value(lap, LapTraceChannels.Brake, 0.5), 3);
        Assert.Equal(-0.1, Value(lap, LapTraceChannels.Steering, 0.5), 3);
        Assert.Equal(4, Value(lap, LapTraceChannels.Gear, 0.5));
        Assert.Equal(WatkinsGlen / 100, Value(lap, LapTraceChannels.ElapsedSeconds, 0.5), 2);
        Assert.Equal(lap.LapTimeSeconds, Value(lap, LapTraceChannels.ElapsedSeconds, 1), 3);
        // Between the last row and the line the time runs on, without a jump.
        Assert.Equal(5452.0 / 50, Value(lap, LapTraceChannels.ElapsedSeconds, 5452 / WatkinsGlen), 2);
    }

    [Fact]
    public void ATrackOfAnotherLengthIsRefused()
    {
        SharedLapOffer offer = Read(Lap()).ToSharedLap(Tracks.First(track => track.CircuitId == "monza"), "LMP2 ELMS", null, Now);

        Assert.Null(offer.Lap);
        Assert.Contains("5450 m", offer.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void ATrackWhoseLengthNobodyKnowsTakesTheLapAtItsOwn()
    {
        PlanPickerTrack track = Tracks.First(track => track.CircuitId == "lusail");
        Assert.Null(track.LengthMeters);

        SharedLap lap = Assert.IsType<SharedLap>(Read(Lap()).ToSharedLap(track, "LMP2 ELMS", "", Now).Lap);

        Assert.Equal((109.0, "Unknown driver"), (lap.LapTimeSeconds, lap.Attribution));
        // The lap stops short of the line, so its length must not pass for the track's.
        Assert.Null(lap.Context.TrackLengthMeters);
    }

    [Theory]
    [InlineData(5815, "sebring")]
    [InlineData(5810, "sebring")] // Nearer to Paul Ricard's 5807 m, which a lap cannot run past.
    [InlineData(5800, "paul-ricard")]
    public void TracksOfNearlyOneLengthAreToldApart(int meters, string circuit) =>
        Assert.Equal(circuit, Read(Lap(meters)).SuggestTrack(Tracks)?.CircuitId);

    [Fact]
    public void ALapNoTrackFitsSuggestsNone() => Assert.Null(Read(Lap(meters: 5200)).SuggestTrack(Tracks));

    [Theory]
    [InlineData("name,amount\nfuel,3", "not a telemetry lap")]
    [InlineData("", "not a telemetry lap")]
    [InlineData("distance [m],L5 time [ms],L7 time [ms]", "several laps")]
    [InlineData("distance [m],L5 time [ms],L5 speed [km/h]", "\"speed [m/s]\"")]
    [InlineData(Header + "\n0,0,50,1,0,0,4,0,0\n5,100,fast,1,0,0,4,0,0", "line 3")]
    [InlineData(Header, "no driven lap")]
    public void AFileThatCannotBeReadSaysWhy(string text, string reason)
    {
        TelemetryCsvReadResult read = TelemetryCsvLap.Read(new StringReader(text));

        Assert.Null(read.Lap);
        Assert.Contains(reason, read.Error, StringComparison.Ordinal);
    }

    [Fact]
    public void NumbersReadTheSameWhateverTheMachinesLanguage()
    {
        CultureInfo before = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            Assert.Equal(109, Read(Lap()).LapTimeSeconds(null), 3);
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    private static TelemetryCsvLap Read(string text) =>
        Assert.IsType<TelemetryCsvLap>(TelemetryCsvLap.Read(new StringReader(text)).Lap);

    private static double Value(SharedLap lap, string channel, double position) =>
        Assert.IsType<double>(lap.Trace.ValueAt(channel, position));

    /// <summary>A lap at 50 m/s, a row every 5 m, ending a few metres short of the line as the real files do.</summary>
    private static string Lap(int meters = 5450)
    {
        StringBuilder text = new(Header);
        for (int at = 0; at <= meters; at += 5)
        {
            text.Append(CultureInfo.InvariantCulture, $"\n{at},{at * 20},50.0,0.25,0.75,-0.1,4,0,0");
        }

        return text.ToString();
    }
}
