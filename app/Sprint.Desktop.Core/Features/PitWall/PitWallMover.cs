using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Live;

namespace Sprint.Desktop.Features.PitWall;

/// <summary>
/// The driver's side of <see cref="PitWallMoves"/>: where every car is now, about 30 times a second.
/// <para>
/// LMU scores the field only five times a second, so the other cars are carried forward from their
/// last scored place at the speed they made between the last two, for at most <see cref="Ahead"/>;
/// the next score corrects them by a few metres. Our own car comes from its telemetry, which is
/// fresh every frame. Speeds are timed on the game's scoring clock (<see cref="SessionInfo.SessionTime"/>),
/// since a score is only noticed at the next send, up to a frame late; how far a car is carried is
/// timed by the frames' own timestamps. One instance per link; not thread-safe.
/// </para>
/// </summary>
public sealed class PitWallMover
{
    /// <summary>The longest a car is carried past its last scored place: a little over two scoring updates.</summary>
    public static readonly TimeSpan Ahead = TimeSpan.FromMilliseconds(450);

    /// <summary>Faster than this between two scores is a jump (to the garage, a reset), not driving: the car is held still.</summary>
    private const double MaxSpeed = 120;

    private static readonly TirePosition[] Corners = [TirePosition.FrontLeft, TirePosition.FrontRight, TirePosition.RearLeft, TirePosition.RearRight];

    private readonly Dictionary<int, Scored> _scored = [];

    /// <summary>Every car's place now, and our tyres; <paramref name="flatSpots"/> from the driver's <see cref="FlatSpotTracker"/>.</summary>
    public PitWallMoves Build(TelemetryFrame frame, IReadOnlyList<FlatSpot> flatSpots)
    {
        ArgumentNullException.ThrowIfNull(frame);
        IReadOnlyList<FieldCar> field = frame.Field ?? [];
        double? length = frame.Session.TrackLengthMeters is > 0 and { } meters ? meters : null;
        this.Follow(field, frame.Timestamp, frame.Session.SessionTime, length);

        List<PitWallMove> moves = new(field.Count);
        foreach (FieldCar car in field)
        {
            if (!this._scored.TryGetValue(car.Id, out Scored? scored))
                continue;

            double seconds = Math.Clamp((frame.Timestamp - scored.At).TotalSeconds, 0, Ahead.TotalSeconds);
            double distance = scored.Distance + (scored.Speed * seconds);
            double fraction = length is { } lap ? Wrap(distance / lap) : 0;
            double x = scored.X + (scored.VelocityX * seconds);
            double z = scored.Z + (scored.VelocityZ * seconds);
            if (car.IsPlayer && frame.Session.InCar)
            {
                fraction = Math.Clamp(frame.Lap.TrackPosition, 0, 1);
                if (frame.Car.Pose is { } pose)
                    (x, z) = (pose.PositionX, pose.PositionZ);
            }

            moves.Add(new PitWallMove(car.Id, Math.Round(fraction, 4), Math.Round(x, 1), Math.Round(z, 1)));
        }

        return new PitWallMoves(moves, [.. Corners.Select(corner => PitWallBoardBuilder.Tyre(frame, corner, flatSpots))]);
    }

    /// <summary>
    /// Takes a new score, noticed <paramref name="at"/> and scored at <paramref name="clock"/> on the game's
    /// clock, once any car's place changed since the last: then every car is scored again, so one that
    /// stood still gets no speed rather than keeping its last.
    /// </summary>
    private void Follow(IReadOnlyList<FieldCar> field, DateTimeOffset at, double clock, double? length)
    {
        bool scored = this._scored.Count != field.Count || field.Any(car => !this._scored.TryGetValue(car.Id, out Scored? before) || !before.Shows(car));
        if (!scored)
            return;

        Dictionary<int, Scored> next = new(field.Count);
        foreach (FieldCar car in field)
            next[car.Id] = Scored.After(this._scored.GetValueOrDefault(car.Id), car, at, clock, length);

        this._scored.Clear();
        foreach ((int id, Scored score) in next)
            this._scored[id] = score;
    }

    private static double Wrap(double fraction) => fraction - Math.Floor(fraction);

    /// <summary>
    /// A car's last score, when it was noticed (<see cref="At"/>) and scored on the game's clock (<see cref="Clock"/>),
    /// and the speed it made since the one before: along the lap and across the world, m/s.
    /// </summary>
    private sealed record Scored(double Distance, double X, double Z, DateTimeOffset At, double Clock, double Speed, double VelocityX, double VelocityZ)
    {
        public bool Shows(FieldCar car) => this.Distance == car.LapDistanceMeters && this.X == car.PositionX && this.Z == car.PositionZ;

        public static Scored After(Scored? before, FieldCar car, DateTimeOffset at, double clock, double? length)
        {
            double distance = car.LapDistanceMeters;
            Scored still = new(distance, car.PositionX, car.PositionZ, at, clock, 0, 0, 0);
            // The game's clock, unless it did not move (a source without one): then when the score was noticed.
            double seconds = before is null ? 0 : clock > before.Clock ? clock - before.Clock : (at - before.At).TotalSeconds;
            if (before is null || seconds is <= 0 or > 1 || car.InPitLane || car.InGarage)
                return still;

            double travelled = distance - before.Distance;
            // Across the line the lap distance starts again from 0.
            if (length is { } lap && travelled < -lap / 2)
                travelled += lap;
            double speed = travelled / seconds;
            double velocityX = (car.PositionX - before.X) / seconds;
            double velocityZ = (car.PositionZ - before.Z) / seconds;
            if (Math.Abs(speed) > MaxSpeed || Math.Sqrt((velocityX * velocityX) + (velocityZ * velocityZ)) > MaxSpeed)
                return still;

            return still with { Speed = speed, VelocityX = velocityX, VelocityZ = velocityZ };
        }
    }
}
