using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Live;
using Xunit;

namespace Sprint.Desktop.Tests;

public sealed class FlatSpotTrackerTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 9, 20, 0, 0, TimeSpan.Zero);

    [Fact]
    public void AWheelThatStoodStillScrapesOnePatchWhileOneStillTurningSpreadsTheSameSlide()
    {
        // Half a second at 40 m/s sliding: the stopped wheel scrapes all 20 m on one patch.
        FlatSpot stopped = Drive(new FlatSpotTracker(), Locked(rotation: 0), frames: 15)[0];
        // The same slide with the wheel turning 40 rad/s: 6.8 m of tread, three times round a
        // 2.1 m tyre, so the worst strip lies on the road for a few frames only.
        FlatSpot turning = Drive(new FlatSpotTracker(), Locked(rotation: 40), frames: 15)[0];

        Assert.Equal((1, 20.0), (stopped.Lockups, stopped.Severity));
        Assert.Equal((1, 2.7), (turning.Lockups, turning.Severity));
    }

    [Fact]
    public void WithoutTheBrakeASlidingWheelIsNoLockup()
    {
        FlatSpotTracker tracker = new();

        IReadOnlyList<FlatSpot> spun = Drive(tracker, Locked(rotation: 0), frames: 15, brake: 0);

        Assert.All(spun, spot => Assert.Equal((0, 0.0), (spot.Lockups, spot.Severity)));
    }

    [Fact]
    public void AFreshTyreStartsItsCornerOverButAMissingWearReadingDoesNot()
    {
        FlatSpotTracker tracker = new();
        Drive(tracker, Locked(rotation: 0, wear: 80), frames: 15);

        // LMU reads 0 now and then; back at 80 it is the same tyre.
        tracker.Update(Frame(T0.AddSeconds(5), Rolling(wear: 0), brake: 0));
        Assert.Equal(1, tracker.Update(Frame(T0.AddSeconds(6), Rolling(wear: 80), brake: 0))[0].Lockups);
        IReadOnlyList<FlatSpot> fresh = tracker.Update(Frame(T0.AddSeconds(10), Rolling(wear: 100), brake: 0));

        Assert.Equal((0, 0.0), (fresh[0].Lockups, fresh[0].Severity));
    }

    /// <summary><paramref name="frames"/> frames 1/30 s apart of <paramref name="locked"/>, then a rolling one a moment later to end the lockup.</summary>
    private static IReadOnlyList<FlatSpot> Drive(FlatSpotTracker tracker, TireState locked, int frames, float brake = 1)
    {
        for (int index = 0; index <= frames; index++)
            tracker.Update(Frame(T0.AddSeconds(index / 30.0), locked, brake));
        // Gripping past Rejoin ends it.
        TireState gripping = Rolling(locked.WearPercent) with { RotationRadiansPerSecond = 0 };
        IReadOnlyList<FlatSpot> spots = [];
        for (int index = 1; index <= 4; index++)
            spots = tracker.Update(Frame(T0.AddSeconds((frames / 30.0) + (index * 0.05)), gripping, brake));
        return spots;
    }

    private static TireState Locked(float rotation, float wear = 90) => new()
    {
        Position = TirePosition.FrontLeft,
        LongitudinalGroundVelocity = -40,
        LongitudinalPatchVelocity = -40,
        RotationRadiansPerSecond = rotation,
        RadiusMeters = 0.34f,
        WearPercent = wear,
    };

    private static TireState Rolling(float wear) => new()
    {
        Position = TirePosition.FrontLeft,
        LongitudinalGroundVelocity = -40,
        LongitudinalPatchVelocity = -1,
        RotationRadiansPerSecond = 117,
        RadiusMeters = 0.34f,
        WearPercent = wear,
    };

    private static TelemetryFrame Frame(DateTimeOffset at, TireState frontLeft, float brake) => new()
    {
        Timestamp = at,
        Session = new SessionInfo { Track = "Monza", SessionType = SessionType.Race, InCar = true },
        Car = new CarState { Brake = brake },
        Tires = [frontLeft],
    };
}
