using Sprint.Desktop.Api.Telemetry;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <summary>Which segment of the plan the page is showing. Local page state only —
/// this is a state choice inside one destination, never shell navigation.</summary>
public enum PlannerSegmentTab
{
    Qualifying,
    Race,
}

/// <summary>A game/car/track triple, used for prefill and history lookups.</summary>
public sealed record PlanContext(string Game, string Car, string Track)
{
    public static PlanContext Empty { get; } = new("", "", "");

    public bool IsEmpty =>
        string.IsNullOrWhiteSpace(this.Game)
        && string.IsNullOrWhiteSpace(this.Car)
        && string.IsNullOrWhiteSpace(this.Track);
}

/// <summary>Something Quick mode could not detect and therefore has to ask for.</summary>
public enum QuickPlanField
{
    /// <summary>Game, car or track is still unknown.</summary>
    Context,

    /// <summary>The sim has not said how long the race is.</summary>
    RaceLength,

    /// <summary>
    /// No lap history with both a lap time and fuel for this context, so Quick plan's lap time and
    /// fuel fields start empty rather than filled from the driver's laps.
    /// </summary>
    Fuel,
}

/// <summary>
/// What Sprint already knows about the session the driver is about to run, and what it does
/// not. Quick mode renders the known parts read-only and asks only for
/// <see cref="MissingFields"/>, so the form shrinks by itself as detection improves.
/// </summary>
public sealed record PlanDetection(
    PlanContext Context,
    RaceLengthFormat RaceLengthFormat,
    double RaceLengthValue,
    bool HasFuelHistory)
{
    /// <summary>Every part of the context is known, so none of it needs typing.</summary>
    public bool ContextComplete =>
        !string.IsNullOrWhiteSpace(this.Context.Game)
        && !string.IsNullOrWhiteSpace(this.Context.Car)
        && !string.IsNullOrWhiteSpace(this.Context.Track);

    public bool RaceLengthKnown => this.RaceLengthFormat != RaceLengthFormat.Unknown && this.RaceLengthValue > 0;

    /// <summary>
    /// The gaps, in the order the modal shows them. Empty means Quick mode is a read-only
    /// summary plus <c>Create</c>.
    /// </summary>
    public IReadOnlyList<QuickPlanField> MissingFields
    {
        get
        {
            List<QuickPlanField> missing = new List<QuickPlanField>(capacity: 3);
            if (!this.ContextComplete)
            {
                missing.Add(QuickPlanField.Context);
            }

            if (!this.RaceLengthKnown)
            {
                missing.Add(QuickPlanField.RaceLength);
            }

            if (!this.HasFuelHistory)
            {
                missing.Add(QuickPlanField.Fuel);
            }

            return missing;
        }
    }
}

/// <summary>Whether a plan may claim the single active slot, and an honest reason when it
/// may not — shown inline next to the disabled action rather than hidden in a tooltip.</summary>
public sealed record PlanActivation(bool CanActivate, string Reason)
{
    public static PlanActivation Allowed { get; } = new(true, "");
}

/// <summary>
/// The Session Planner page's interaction seam (#100). It owns page state — the plan in
/// view and the selected segment tab — and turns user intent into
/// <see cref="SessionPlannerService"/> calls. Deliberately free of Avalonia so every
/// acceptance criterion is a unit test; <see cref="SessionPlannerView"/> is the thin
/// renderer above it.
/// </summary>
public sealed class SessionPlannerController
{
    private readonly SessionPlannerService _service;
    private readonly IFuelHistorySource _fuelHistory;
    private readonly Func<PlanContext> _lastSeenContext;
    private readonly ILapHistoryStore _lapHistory;
    private readonly Func<DateTimeOffset> _clock;

    private string? _selectedPlanId;
    private PlannerSegmentTab? _selectedTab;
    private (PlanTargetScope Scope, string? ProgramType)? _selectedTargetScope;
    private bool _specificLapPickerOpen;

    /// <param name="lapHistory">
    /// The corpus target selection resolves against (#186). Omitted means an empty corpus, so
    /// the page offers no preset and asks the driver for the value instead.
    /// </param>
    public SessionPlannerController(
        SessionPlannerService service,
        IFuelHistorySource fuelHistory,
        Func<PlanContext> lastSeenContext,
        ILapHistoryStore? lapHistory = null,
        Func<DateTimeOffset>? clock = null)
    {
        this._service = service ?? throw new ArgumentNullException(nameof(service));
        this._fuelHistory = fuelHistory ?? throw new ArgumentNullException(nameof(fuelHistory));
        this._lastSeenContext = lastSeenContext ?? throw new ArgumentNullException(nameof(lastSeenContext));
        this._lapHistory = lapHistory ?? EmptyLapHistoryStore.Instance;
        this._clock = clock ?? (() => DateTimeOffset.UtcNow);
    }

    /// <summary>Raised after any state change, so the shell can repaint the page.</summary>
    public event EventHandler? Changed;

    /// <summary>Every plan, newest first, including completed history.</summary>
    public IReadOnlyList<SessionPlan> History => this._service.Plans;

    public bool HasPlans => this._service.Plans.Count > 0;

    /// <summary>The plans still ahead of or in a session, newest first — the overview's
    /// main list.</summary>
    public IReadOnlyList<SessionPlan> OpenPlans =>
        [.. this._service.Plans.Where(plan => plan.Status is not (PlanStatus.Completed or PlanStatus.Abandoned))];

    /// <summary>Plans that have run their course, newest first — collapsed on the overview.</summary>
    public IReadOnlyList<SessionPlan> CompletedPlans =>
        [.. this._service.Plans.Where(plan => plan.Status is PlanStatus.Completed or PlanStatus.Abandoned)];

    /// <summary>
    /// The plan the page is showing, or null for the overview. Only an explicit choice —
    /// opening, creating, or taking over a plan — leaves the overview; an armed or tracking
    /// plan is prominent in the list rather than hijacking the page.
    /// </summary>
    public SessionPlan? PlanInView =>
        this._selectedPlanId is null ? null : this._service.Find(this._selectedPlanId);

    public SessionPlan? ActivePlan => this._service.ActivePlan;

    /// <summary>Hidden in exactly one case: no plans exist, so there is nothing to switch.</summary>
    public bool SegmentedControlVisible => this.HasPlans;

    /// <summary>Qualifying stays present but unselectable when the plan skips it — segments
    /// are not removed dynamically.</summary>
    public bool QualifyingTabEnabled => this.PlanInView?.QualifyingIncluded ?? false;

    public string QualifyingTabLabel => this.QualifyingTabEnabled ? "Qualifying" : "Skipped";

    /// <summary>Defaults to Qualifying when the plan includes it, Race otherwise.</summary>
    public PlannerSegmentTab SelectedTab
    {
        get
        {
            PlannerSegmentTab fallback = this.QualifyingTabEnabled ? PlannerSegmentTab.Qualifying : PlannerSegmentTab.Race;
            if (this._selectedTab is not { } tab)
            {
                return fallback;
            }

            return tab == PlannerSegmentTab.Qualifying && !this.QualifyingTabEnabled ? fallback : tab;
        }
    }

    /// <summary>The race-format mismatch message for the plan in view, or null. The service
    /// raises the warning during ingestion; the page only surfaces it.</summary>
    public string? RaceFormatWarning => this.PlanInView?
        .Warnings
        .FirstOrDefault(warning => warning.Kind == "race-format-mismatch")?
        .Message;

    public void SelectTab(PlannerSegmentTab tab)
    {
        if (tab == PlannerSegmentTab.Qualifying && !this.QualifyingTabEnabled)
        {
            return;
        }

        this._selectedTab = tab;
        this._specificLapPickerOpen = false;
        this.RaiseChanged();
    }

    public void SelectPlan(string planId)
    {
        if (this._service.Find(planId) is null)
        {
            return;
        }

        this._selectedPlanId = planId;
        this._selectedTab = null;
        this._specificLapPickerOpen = false;
        this.RaiseChanged();
    }

    /// <summary>Returns the page to the overview.</summary>
    public void ClosePlan()
    {
        this._selectedPlanId = null;
        this._selectedTab = null;
        this._specificLapPickerOpen = false;
        this.RaiseChanged();
    }

    /// <summary>
    /// The navigation-time reset: entering the page always lands on the overview, not on
    /// whatever was open when the driver left. Raises nothing — the shell repaints the page
    /// right after navigating, and an event here would repaint the page being left.
    /// </summary>
    public void ResetToOverview()
    {
        this._selectedPlanId = null;
        this._selectedTab = null;
        this._specificLapPickerOpen = false;
    }

    public SessionPlan CreatePlan(CreatePlanRequest request)
    {
        SessionPlan plan = this._service.CreatePlan(request);
        // The driver lands inside the plan they just made — arming it and setting targets is
        // what creation is for — with the overview one click away.
        this._selectedPlanId = plan.Id;
        this._selectedTab = null;
        this._specificLapPickerOpen = false;
        this.RaiseChanged();
        return plan;
    }

    public void Arm(string planId)
    {
        this._service.Arm(planId);
        this.RaiseChanged();
    }

    public void StartNow(string planId, SegmentKind kind)
    {
        this._service.StartTracking(planId, kind);
        this.RaiseChanged();
    }

    public void Stop(string planId)
    {
        this._service.StopTracking(planId);
        this.RaiseChanged();
    }

    public void Disarm(string planId)
    {
        this._service.Disarm(planId);
        this.RaiseChanged();
    }

    /// <summary>
    /// Deletes the plan outright. The UI gates this behind a destructive confirm; a deleted
    /// plan that was in view lands the page back on the overview.
    /// </summary>
    public void DeletePlan(string planId)
    {
        this._service.DeletePlan(planId);
        if (this._selectedPlanId == planId)
        {
            this._selectedPlanId = null;
            this._selectedTab = null;
            this._specificLapPickerOpen = false;
        }

        this.RaiseChanged();
    }

    /// <summary>
    /// Values a new plan starts from: the persisted last-seen telemetry context, else the
    /// most recent plan's context, else empty. Persisted context comes first because a plan
    /// is created before entering a car, when the live frame has nothing to report.
    /// </summary>
    public PlanContext Prefill()
    {
        PlanContext lastSeen = this._lastSeenContext();
        if (!lastSeen.IsEmpty)
        {
            return lastSeen;
        }

        SessionPlan? recent = this._service.Plans.FirstOrDefault();
        return recent is null
            ? PlanContext.Empty
            : new PlanContext(recent.Game, recent.Car, recent.Track);
    }

    /// <summary>
    /// What Quick mode can fill in for itself from <paramref name="session"/>, falling back to
    /// the remembered context for anything the sim has not reported yet (the car is commonly
    /// unknown until the driver has a vehicle).
    /// <para>
    /// Race length is taken only from a race: the lap count when there is one, else the total
    /// session time converted to minutes, each inside <see cref="PlanLimits"/>. A practice's 90
    /// minutes say nothing about the race, so outside a race, or with an implausible or absent
    /// length, it is reported as <see cref="RaceLengthFormat.Unknown"/> and the modal asks:
    /// committing a garbage number here would quietly become a garbage fuel estimate.
    /// </para>
    /// </summary>
    public PlanDetection Detect(SessionInfo session)
    {
        ArgumentNullException.ThrowIfNull(session);

        PlanContext remembered = this._lastSeenContext();
        // The car's name, not the game's entry name (CarNames): a plan is matched to history by it.
        PlanContext context = new PlanContext(
            Coalesce(session.Game, remembered.Game),
            Coalesce(CarNames.Of(session), remembered.Car),
            Coalesce(session.Track, remembered.Track));

        (RaceLengthFormat format, double value) = session switch
        {
            { SessionType: not SessionType.Race } => (RaceLengthFormat.Unknown, 0d),
            { MaxLaps: > 0 and <= PlanLimits.MaxRaceLaps } => (RaceLengthFormat.LapBased, (double)session.MaxLaps),
            { TotalSessionTime: > 0 and <= PlanLimits.MaxRaceMinutes * 60 } => (RaceLengthFormat.TimeBased, session.TotalSessionTime.Value / 60),
            _ => (RaceLengthFormat.Unknown, 0d),
        };

        return new PlanDetection(context, format, value, this.HasFuelHistory(context));
    }

    private static string Coalesce(string reported, string remembered) =>
        string.IsNullOrWhiteSpace(reported) ? remembered : reported;

    /// <summary>
    /// The game/car/track values the creation sheet offers, from the corpus plus the live
    /// context. Exposed here rather than built in the view so the sheet cannot drift from the
    /// spellings the lap-history bucket is actually keyed on.
    /// </summary>
    public PlanContextOptions ContextOptions() =>
        PlanContextOptions.From(this._lapHistory, this._lastSeenContext());

    /// <summary>
    /// The New plan dialog's car and track tiles (<see cref="PlanPicker"/>) for the game of
    /// <paramref name="detected"/>, the context the dialog opens on, which is offered even before it
    /// has a lap. Over the whole corpus, as the fuel estimate is: the store caches it.
    /// </summary>
    public PlanPicker Picker(PlanContext detected)
    {
        ArgumentNullException.ThrowIfNull(detected);
        string game = string.IsNullOrWhiteSpace(detected.Game) ? PlanPicker.DefaultGame : detected.Game;
        return PlanPicker.For(game, this._lapHistory.LoadAll(), detected);
    }

    /// <summary>Whether the lap history has both a lap time and fuel per lap for this context's
    /// race (#50), so the plan dialogs' fuel fields start filled.</summary>
    public bool HasFuelHistory(PlanContext context) =>
        this._fuelHistory.ForRace(context).IsComplete;

    /// <summary>
    /// The plan dialogs' fuel calculator: the lap history for the inputs' car and track, which
    /// the dialogs pre-fill from, and the race worked out from the inputs. The tank of the car in
    /// the game (<paramref name="liveTankLiters"/>) stands in for a recorded one only when the
    /// inputs name the car and track <paramref name="session"/> reports — the session about to be
    /// driven; another car may hold a different tank.
    /// </summary>
    public PlanFuelPreview PreviewFuel(PlanFuelInputs inputs, SessionInfo session, double? liveTankLiters)
    {
        ArgumentNullException.ThrowIfNull(inputs);
        ArgumentNullException.ThrowIfNull(session);

        FuelHistoryFigures history = this._fuelHistory.ForRace(inputs.Context);
        PlanContext driven = new PlanContext(session.Game, CarNames.Of(session), session.Track);
        double? tank = inputs.Context == driven ? liveTankLiters : null;
        return new PlanFuelPreview(history, RaceFuelEstimate.ForInputs(inputs, history, tank));
    }

    /// <summary>
    /// Whether <paramref name="planId"/> may claim the active slot. The UI disables the
    /// action and shows <see cref="PlanActivation.Reason"/> instead of letting the service's
    /// double-claim exception surface.
    /// </summary>
    public PlanActivation CanActivate(string planId)
    {
        SessionPlan? active = this._service.ActivePlan;
        if (active is null || active.Id == planId)
        {
            return PlanActivation.Allowed;
        }

        string name = string.IsNullOrWhiteSpace(active.Name) ? "Another plan" : active.Name;
        return new PlanActivation(false, $"{name} is active");
    }

    /// <summary>
    /// The segment the plan would naturally run next: qualifying while the plan includes it
    /// and it has not run yet, the race otherwise. The page draws exactly one primary start
    /// action, and this is the one it points at.
    /// </summary>
    public SegmentKind NextSegment(SessionPlan plan)
    {
        ArgumentNullException.ThrowIfNull(plan);
        return plan.QualifyingIncluded
            && plan.Segments.All(segment => segment.Kind != SegmentKind.Qualifying)
                ? SegmentKind.Qualifying
                : SegmentKind.Race;
    }

    /// <summary>
    /// Whether starting the race now would skip a qualifying the plan includes but has not
    /// run. True gates the race start behind a confirm — a skip must never be one stray
    /// click away from a driver who meant to qualify.
    /// </summary>
    public bool StartingRaceSkipsQualifying(SessionPlan plan) =>
        this.NextSegment(plan) == SegmentKind.Qualifying;

    /// <summary>
    /// Explicit takeover: frees whatever holds the slot — disarming an armed plan, stopping a
    /// tracking one — then arms <paramref name="planId"/>. The UI gates this behind a confirm.
    /// </summary>
    public void TakeOver(string planId)
    {
        if (this._service.Find(planId) is null)
        {
            return;
        }

        if (this._service.ActivePlan is { } active && active.Id != planId)
        {
            this._service.ReleaseActiveSlot();
        }

        this._service.Arm(planId);
        this._selectedPlanId = planId;
        this._selectedTab = null;
        this.RaiseChanged();
    }

    /// <summary>
    /// The (scope, statistic) pairs the corpus can offer for the plan in view (#186). Empty
    /// when there is no history for the plan's context, in which case the driver sets the
    /// value directly — see <see cref="PlanTargetChoices.NoHistoryMessage"/>.
    /// </summary>
    public PlanTargetChoices TargetChoices()
    {
        if (this.PlanInView is not { } plan)
        {
            return PlanTargetChoices.None;
        }

        return PlanTargetResolver.Choices(this._lapHistory, HistoryContext(plan), plan.Mode);
    }

    /// <summary>
    /// The scope the selector is showing: an explicit pick, else the first one offered. A pick
    /// the corpus no longer offers falls back rather than leaving the selector on nothing —
    /// the same rule the segment tabs use for a skipped qualifying.
    /// </summary>
    public PlanTargetScopeGroup? SelectedTargetScope(PlanTargetChoices choices)
    {
        ArgumentNullException.ThrowIfNull(choices);
        if (this._selectedTargetScope is { } selected
            && choices.Scope(selected.Scope, selected.ProgramType) is { } group)
        {
            return group;
        }

        return choices.Scopes.FirstOrDefault();
    }

    public void SelectTargetScope(PlanTargetScope scope, string? programType = null)
    {
        this._selectedTargetScope = (scope, programType);
        // Another scope offers different laps; a picker left open would show the previous
        // scope's list for one paint.
        this._specificLapPickerOpen = false;
        this.RaiseChanged();
    }

    /// <summary>
    /// Whether the specific-lap list is showing. The list holds every recorded lap for the
    /// scope, so it stays out of the way until the driver asks for it by picking
    /// <c>Specific</c> on the statistic row.
    /// </summary>
    public bool SpecificLapPickerOpen => this._specificLapPickerOpen;

    public void OpenSpecificLapPicker()
    {
        this._specificLapPickerOpen = true;
        this.RaiseChanged();
    }

    /// <summary>The stored target for <paramref name="kind"/> on the plan in view, or null.</summary>
    public PlanTarget? TargetFor(SegmentKind kind) => this.PlanInView?.TargetsFor(kind)?.LapTime;

    /// <summary>
    /// Whether an edit made now would only take effect at the next start/finish line (#189).
    /// True exactly while a session is live: targets latch at the line, so the lap in progress
    /// keeps the one it was started with, and the page has to say so rather than let a driver
    /// read the current lap's delta against a target it was never driven against.
    /// </summary>
    public bool TargetsApplyFromNextLap => this.PlanInView?.Status == PlanStatus.Tracking;

    /// <summary>Stores <paramref name="option"/> as the lap-time target for <paramref name="kind"/>.</summary>
    public void SetTarget(SegmentKind kind, PlanTargetOption option)
    {
        ArgumentNullException.ThrowIfNull(option);
        this.StoreTarget(kind, option.ToTarget(this._clock()));
    }

    /// <summary>Removes the lap-time target for <paramref name="kind"/>, leaving none set.</summary>
    public void ClearTarget(SegmentKind kind)
    {
        if (this.PlanInView is not { } plan || plan.TargetsFor(kind) is not { } targets)
        {
            return;
        }

        targets.LapTime = null;
        this._specificLapPickerOpen = false;
        this._service.UpdatePlan(plan);
        this.RaiseChanged();
    }

    private void StoreTarget(SegmentKind kind, PlanTarget target)
    {
        if (this.PlanInView is not { } plan)
        {
            return;
        }

        PlanTargets? targets = plan.TargetsFor(kind);
        if (targets is null)
        {
            targets = new PlanTargets { Kind = kind };
            plan.Targets.Add(targets);
        }

        targets.LapTime = target;
        // Whatever opened the picker, a stored choice answers it.
        this._specificLapPickerOpen = false;
        this._service.UpdatePlan(plan);
        this.RaiseChanged();
    }

    // The corpus keys on the layout actually driven and the car model; the plan's Track and
    // Car are those same two fields, captured from the same telemetry the recorder writes.
    private static LapHistoryContext HistoryContext(SessionPlan plan) => new()
    {
        Game = plan.Game,
        TrackCourse = plan.Track,
        CarModel = plan.Car,
    };

    private void RaiseChanged() => Changed?.Invoke(this, EventArgs.Empty);
}
