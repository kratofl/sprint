using System.Globalization;
using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.LiveCompare;

/// <summary>What the app shows of training: the target and the HUD.</summary>
/// <param name="HudOpen">Training: the HUD is up and chasing the target.</param>
/// <param name="Arranging">The HUD windows are up and unlocked, to be moved, sized, added or removed on the monitor.</param>
public sealed record LiveCompareState(
    LiveCompareTarget? Target,
    bool HudOpen,
    bool Arranging);

/// <summary>
/// Training against an older lap (#195): which lap the HUD chases, and whether the HUD is up.
/// The rolling window itself is <see cref="LiveCompareController"/>; this is the part the
/// commands drive. Sessions picks the lap (Drive against this lap), Tools runs the HUD.
/// </summary>
public sealed class LiveCompareService
{
    private readonly object _gate = new();
    private readonly LapCorpusBrowser _browser;

    private bool _hudOpen;
    private bool _arranging;

    public LiveCompareService(LapCorpusBrowser browser)
    {
        this._browser = browser ?? throw new ArgumentNullException(nameof(browser));
    }

    public LiveCompareController Controller { get; } = new();

    public bool HudOpen
    {
        get { lock (this._gate) { return this._hudOpen; } }
    }

    /// <summary>
    /// The HUD is being arranged. Its windows are up and take clicks until the driver is done;
    /// otherwise they are click-through, so the game keeps every click while driving.
    /// </summary>
    public bool Arranging
    {
        get { lock (this._gate) { return this._arranging; } }
    }

    /// <summary>
    /// Applies the driver's HUD preferences: which charts a snapshot carries, and the window around
    /// the car. A range outside <see cref="LiveCompareSettings.IsRange"/> (a hand-edited settings
    /// file) is held to it: HUD settings sends back the range it shows, and <c>compare.range</c>
    /// refuses one side out of bounds, so an unclamped value would lock both pickers.
    /// </summary>
    public void Configure(LiveCompareSettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);
        this.Controller.Panels = HudWindowPlan.Panels(HudWindowPlan.Build(settings));
        this.Controller.MetersBehind = Math.Clamp(settings.MetersBehind, LiveCompareSettings.MinMetersBehind, LiveCompareSettings.MaxMetersBehind);
        this.Controller.MetersAhead = Math.Clamp(settings.MetersAhead, LiveCompareSettings.MinMetersAhead, LiveCompareSettings.MaxMetersAhead);
    }

    public LiveCompareState State()
    {
        LiveCompareTarget? target = this.Controller.Target;
        lock (this._gate)
        {
            return new LiveCompareState(target, this._hudOpen, this._arranging);
        }
    }

    /// <summary>
    /// Trains against a lap. Refused for a lap without channels: the HUD draws the target's
    /// traces, and a lap time alone has nothing to draw.
    /// </summary>
    public bool SetTarget(string sessionId, int lapNumber, out string error)
    {
        error = "";
        CorpusLap? lap = this._browser.Find(sessionId, lapNumber);
        if (lap is null)
        {
            error = "That lap is no longer in your laps.";
            return false;
        }

        if (!lap.HasChannels || this._browser.Trace(lap) is not { IsUsable: true } trace)
        {
            error = lap.UnavailableReason ?? "That lap's channels could not be read.";
            return false;
        }

        this.Controller.SetTarget(
            new LiveCompareTarget(lap.SessionId, lap.LapNumber, TargetLabel(lap), lap.LapTimeSeconds, lap.Context),
            trace);
        return true;
    }

    /// <summary>Drops the target. The HUD closes with it: there is nothing left for it to draw.</summary>
    public void ClearTarget()
    {
        this.Controller.SetTarget(null, null);
        lock (this._gate)
        {
            this._hudOpen = false;
        }
    }

    /// <summary>Shows or hides the HUD. Showing it needs a target — an overlay of nothing is not training.</summary>
    public bool SetHudOpen(bool open, out string error)
    {
        error = "";
        if (open && !this.Controller.HasTarget)
        {
            error = "Pick a lap to train against first.";
            return false;
        }

        lock (this._gate)
        {
            this._hudOpen = open;
        }

        return true;
    }

    /// <summary>
    /// Opens the HUD windows unlocked to arrange them, or locks them again. Needs no target:
    /// where a window sits does not depend on what it will draw. Done while not training closes them.
    /// </summary>
    public void SetArranging(bool arranging)
    {
        lock (this._gate)
        {
            this._arranging = arranging;
        }
    }

    /// <summary>"2:05.263 · Lap 5, Sep 28" — what the delta window says it is chasing.</summary>
    private static string TargetLabel(CorpusLap lap)
    {
        string time = PlanTargetResolver.FormatLapTime(lap.LapTimeSeconds);
        if (lap.SharedFrom is { Length: > 0 } from)
        {
            return $"{time} · {from}";
        }

        return lap.SessionStartedAt is { } started
            ? $"{time} · Lap {lap.LapNumber}, {started.ToLocalTime().ToString("MMM d", CultureInfo.InvariantCulture)}"
            : $"{time} · Lap {lap.LapNumber}";
    }
}
