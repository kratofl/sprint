using Sprint.Desktop.Api.Telemetry;

namespace Sprint.Desktop.Features.Live;

/// <summary>
/// How badly one tyre is flat-spotted, as <see cref="FlatSpotTracker"/> estimates it: the metres
/// the worst-hit strip of tread was scraped along the road, summed over this tyre's lockups (0 is
/// none), the lockups counted and the worst single one.
/// </summary>
public sealed record FlatSpot(TirePosition Position, double Severity, int Lockups, double Worst);

/// <summary>
/// Estimates flat spots from lockups; no game reports them. A wheel is locked while the brake is on
/// and its contact patch slides at least <see cref="LockedSlip"/> of the road's speed. A flat spot
/// is one strip of tread scraped along the road, so a lockup follows the tread round the tyre and
/// counts what each strip was scraped while it lay on the road: a wheel that stood still puts all
/// of it on one patch, one still turning spreads it round the tyre. The lockup is worth its worst
/// strip. A spin with the brake on counts too: the wheels stand while the car slides. A fresh tyre
/// (its wear going back up) and a new session start a corner over. Timed by the frames' own
/// timestamps; not thread-safe.
/// </summary>
public sealed class FlatSpotTracker
{
    /// <summary>The length of road a tyre touches at once, metres: the strip one lockup scrapes.</summary>
    public const double ContactPatchMeters = 0.2;

    /// <summary>
    /// The patch sliding at this fraction of the road's speed or more, under braking, is a lockup.
    /// Hard braking peaks at 4–13 %; in LMU a front still turning at half speed or more already
    /// flat-spots its tyre (felt after four such, 2026-12-10).
    /// </summary>
    public const double LockedSlip = 0.25;

    /// <summary>A lockup whose worst strip was scraped less than this (metres) is a twitch, not counted.</summary>
    public const double MinLockup = 1;

    /// <summary>
    /// A wheel that grips again for less than this (seconds) is still the same lockup: in a spin it
    /// catches and locks again many times, mostly on the same strip of tread.
    /// </summary>
    public const double Rejoin = 0.15;

    /// <summary>Slower than this over the road (m/s), slip means nothing: rolling away, parking.</summary>
    private const double MinRoadSpeed = 3;

    private const double MinBrake = 0.05;

    /// <summary>The contact patch in strips of tread; finer would not change the worst strip much.</summary>
    private const int PatchStrips = 4;
    private const double StripMeters = ContactPatchMeters / PatchStrips;

    private const double MaxStepSeconds = 0.1;

    /// <summary>When a game gives no radius.</summary>
    private const double DefaultRadius = 0.34;

    private static readonly TirePosition[] Corners = [TirePosition.FrontLeft, TirePosition.FrontRight, TirePosition.RearLeft, TirePosition.RearRight];

    private readonly Dictionary<TirePosition, Corner> _corners = Corners.ToDictionary(corner => corner, _ => new Corner());
    private DateTimeOffset? _lastAt;
    private string _session = "";

    /// <summary>Takes one frame; the four corners front left to rear right, an ongoing lockup counted as it grows.</summary>
    public IReadOnlyList<FlatSpot> Update(TelemetryFrame frame)
    {
        ArgumentNullException.ThrowIfNull(frame);
        string session = $"{frame.Session.Track}|{frame.Session.SessionType}";
        if (session != this._session)
        {
            this._session = session;
            foreach (Corner corner in this._corners.Values)
                corner.Reset();
        }

        double seconds = this._lastAt is { } last ? Math.Clamp((frame.Timestamp - last).TotalSeconds, 0, MaxStepSeconds) : 0;
        this._lastAt = frame.Timestamp;
        bool braking = frame.Car.Brake >= MinBrake && frame.Session.InCar;
        foreach (TireState tire in frame.Tires)
        {
            if (this._corners.TryGetValue(tire.Position, out Corner? corner))
                corner.Follow(tire, braking, seconds);
        }

        return [.. Corners.Select(position => this._corners[position].Report(position))];
    }

    private sealed class Corner
    {
        private double _severity;
        private int _lockups;
        private double _worst;
        private double? _wear;
        private bool _locked;

        /// <summary>Metres each strip of tread round the tyre was scraped in the open lockup.</summary>
        private double[] _scraped = [];

        /// <summary>How far the tread has turned since the lockup began, metres: where the patch is.</summary>
        private double _turned;

        /// <summary>Seconds the wheel has gripped since it was last locked, while that lockup is still open.</summary>
        private double _gripping;

        public void Follow(TireState tire, bool braking, double seconds)
        {
            // A fresh tyre: wear only ever goes down on one. LMU reads 0 for a moment now and then,
            // which is no reading at all, not a worn-out tyre.
            if (tire.WearPercent > 0)
            {
                if (this._wear is { } wear && tire.WearPercent > wear + 1)
                    this.Reset();
                this._wear = tire.WearPercent;
            }

            double road = Math.Abs(tire.LongitudinalGroundVelocity);
            double slide = Math.Abs(tire.LongitudinalPatchVelocity);
            bool locked = braking && road >= MinRoadSpeed && slide >= LockedSlip * road;
            if (!locked && !this._locked)
                return;

            double radius = tire.RadiusMeters > 0 ? tire.RadiusMeters : DefaultRadius;
            if (!this._locked)
                this.Open(radius);
            if (locked)
            {
                this._gripping = 0;
                this.Scrape(slide * seconds);
            }

            // The tread keeps turning, also while the wheel grips in between.
            this._turned += Math.Abs(tire.RotationRadiansPerSecond) * radius * seconds;
            if (locked)
                return;

            this._gripping += seconds;
            if (this._gripping < Rejoin)
                return;

            double lockup = this.Ongoing();
            if (lockup > 0)
            {
                this._severity += lockup;
                this._lockups++;
                this._worst = Math.Max(this._worst, lockup);
            }

            this.Close();
        }

        public FlatSpot Report(TirePosition position) =>
            new(position, Math.Round(this._severity + this.Ongoing(), 1), this._lockups, Math.Round(this._worst, 1));

        public void Reset()
        {
            this._severity = 0;
            this._lockups = 0;
            this._worst = 0;
            this._wear = null;
            this.Close();
        }

        private void Open(double radius)
        {
            this._locked = true;
            this._scraped = new double[Math.Max(PatchStrips, (int)Math.Round(2 * Math.PI * radius / StripMeters))];
            this._turned = 0;
            this._gripping = 0;
        }

        private void Close()
        {
            this._locked = false;
            this._scraped = [];
            this._turned = 0;
            this._gripping = 0;
        }

        /// <summary>Scrapes every strip on the road now by <paramref name="meters"/>.</summary>
        private void Scrape(double meters)
        {
            long first = (long)(this._turned / StripMeters);
            for (int strip = 0; strip < PatchStrips; strip++)
                this._scraped[(first + strip) % this._scraped.Length] += meters;
        }

        /// <summary>The lockup going on now, its worst strip, once it counts.</summary>
        private double Ongoing()
        {
            double lockup = this._locked ? this._scraped.Max() : 0;
            return lockup >= MinLockup ? lockup : 0;
        }
    }
}
