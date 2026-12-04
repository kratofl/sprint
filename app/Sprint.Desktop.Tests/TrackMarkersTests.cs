using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// Mark this spot (#18): a wheel press while driving drops a marker on the lap at the car's
/// distance from the line, and the filed lap carries it as one of the driver's own notes.
/// </summary>
public sealed class TrackMarkersTests : IDisposable
{
    private const double TrackLength = 7004;
    private static readonly DateTimeOffset Now = new(2026, 12, 4, 18, 0, 0, TimeSpan.Zero);

    private readonly string _folder = Path.Combine(Path.GetTempPath(), "Sprint.TrackMarkersTests", Guid.NewGuid().ToString("N"));
    private readonly LapNotes _notes;
    private readonly TrackMarkers _markers;
    private readonly LapHistoryRecorder _recorder;

    public TrackMarkersTests()
    {
        this._notes = new LapNotes(Path.Combine(this._folder, "lap-notes.json"), clock: () => Now);
        this._markers = new TrackMarkers(this._notes, () => " Alex ");
        this._recorder = new LapHistoryRecorder(new NoLapHistoryStore(), clock: () => Now, idFactory: () => "session", dispatch: work => work(), markers: this._markers);
    }

    public void Dispose()
    {
        if (Directory.Exists(this._folder))
        {
            Directory.Delete(this._folder, recursive: true);
        }
    }

    [Fact]
    public void APressMidLapIsANoteAtTheCarsDistanceOnThatLapOnceItIsFiled()
    {
        this._recorder.Ingest(Driving(lap: 3, position: 0.1));
        this._recorder.Ingest(Driving(lap: 3, position: 0.25));
        this._markers.Press();
        this._recorder.Ingest(Driving(lap: 3, position: 0.5));
        Assert.Empty(this._notes.For("session", 3));

        this._recorder.Ingest(Driving(lap: 4, position: 0, lastLapTime: 131.2));

        LapNote note = Assert.Single(this._notes.For("session", 3));
        Assert.Equal(0.5 * TrackLength, note.DistanceMeters, precision: 3);
        Assert.Equal(TrackMarkers.DefaultText, note.Text);
        Assert.Equal("Alex", note.Author);
        Assert.Empty(this._notes.For("session", 4));
    }

    [Fact]
    public void PressesOnTwoFramesAreTwoNotesAndPressesWithinOneFrameAreOne()
    {
        this._recorder.Ingest(Driving(lap: 3, position: 0.1));
        this._markers.Press();
        this._recorder.Ingest(Driving(lap: 3, position: 0.2));
        this._markers.Press();
        this._markers.Press();
        this._recorder.Ingest(Driving(lap: 3, position: 0.7));
        this._recorder.Ingest(Driving(lap: 4, position: 0, lastLapTime: 131.2));

        Assert.Equal([Math.Round(0.2 * TrackLength, 1), Math.Round(0.7 * TrackLength, 1)], this._notes.For("session", 3).Select(note => Math.Round(note.DistanceMeters, 1)));
    }

    [Fact]
    public void APressInTheGarageThePitLaneOrWithNoLapRunningIsIgnored()
    {
        TelemetryFrame driving = Driving(lap: 3, position: 0.4);
        TelemetryFrame[] ignored =
        [
            driving with { Car = driving.Car with { InGarage = true } },
            driving with { Car = driving.Car with { InPitLane = true } },
            driving with { Session = driving.Session with { InCar = false } },
            driving with { Lap = driving.Lap with { CurrentLap = 0 } },
            // No car or track named: no lap the recorder could file.
            driving with { Session = driving.Session with { Car = "" } },
        ];

        this._recorder.Ingest(Driving(lap: 3, position: 0.1));
        foreach (TelemetryFrame frame in ignored)
        {
            this._markers.Press();
            this._recorder.Ingest(frame);
        }

        // Nothing was kept back for a later frame either.
        this._recorder.Ingest(Driving(lap: 3, position: 0.6));
        this._recorder.Ingest(Driving(lap: 4, position: 0, lastLapTime: 131.2));

        Assert.Empty(this._notes.For("session", 3));
    }

    [Fact]
    public void AMarkerOnALapThatIsNeverFiledGoesWithIt()
    {
        this._recorder.Ingest(Driving(lap: 3, position: 0.1));
        this._markers.Press();
        this._recorder.Ingest(Driving(lap: 3, position: 0.5));
        // The session ends mid-lap.
        this._recorder.Close();

        Assert.Empty(this._notes.For("session", 3));
    }

    private static TelemetryFrame Driving(int lap, double position, double lastLapTime = 0) => new()
    {
        Timestamp = Now,
        Session = new SessionInfo
        {
            Game = "Le Mans Ultimate",
            Track = "Spa-Francorchamps",
            Car = "Porsche 963",
            TrackLengthMeters = TrackLength,
            SessionType = SessionType.Practice,
            InCar = true,
        },
        Car = new CarState { InGarage = false, InPitLane = false, SpeedMetersPerSecond = 60 },
        Lap = new LapState { CurrentLap = lap, TrackPosition = (float)position, CurrentLapTime = 10 + (position * 120), LastLapTime = lastLapTime },
    };

    /// <summary>The marker tests look only at the notes, never at the filed sessions.</summary>
    private sealed class NoLapHistoryStore : ILapHistoryStore
    {
        public IReadOnlyList<LapHistorySession> LoadAll() => [];

        public void Save(LapHistorySession session)
        {
        }

        public void Delete(string sessionId)
        {
        }
    }
}
