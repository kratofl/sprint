using System.Runtime.CompilerServices;
using System.Threading;
using Sprint.Desktop.Api.Telemetry;

namespace Sprint.Desktop.Features.Live;

/// <summary>
/// An immutable, consistent snapshot of what the engine has acquired: the latest
/// (delta-augmented) frame, the source's raw health <see cref="TelemetryStatus"/>,
/// and the measured update rate. Published as a single atomic reference swap (see
/// <see cref="TelemetryEngine.Snapshot"/>). It is a <b>class</b> record on purpose —
/// only the reference is published, so a reader can never observe a torn multi-field
/// value (a <c>readonly record struct</c> would tear under a concurrent read).
/// </summary>
public sealed record EngineSnapshot
{
    public required TelemetryFrame Frame { get; init; }
    public required TelemetryStatus Status { get; init; }
    public double Hz { get; init; }
}

/// <summary>Tunables for the engine loop.</summary>
public sealed record EngineOptions
{
    /// <summary>Pacing between reader iterations while a link is live. Keeps the loop
    /// off a busy-spin against an always-ready source (e.g. the demo) while staying
    /// well above the 30Hz UI handoff.</summary>
    public TimeSpan PollInterval { get; init; } = TimeSpan.FromMilliseconds(5);

    /// <summary>Idle wait between (re)connect probes while no link is established.</summary>
    public TimeSpan ReconnectInterval { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>EMA smoothing for the rate meter.</summary>
    public double RateSmoothing { get; init; } = 0.3;
}

/// <summary>
/// The WS4 telemetry engine: the consumer-side acquisition loop the
/// <see cref="ITelemetrySource"/> contract intentionally keeps off the adapter. It
/// owns a background reader thread that drives Connect/TryRead, a 5s probe/reconnect
/// loop that idles on a dropped link, a <see cref="RateMeter"/> measuring the real
/// frame cadence, and a <see cref="DeltaTracker"/> that augments each frame with
/// lap delta (then <see cref="SectorBestsTracker"/> the session bests, <see cref="Spotter"/>
/// the cars alongside, <see cref="GapTracker"/> the time gaps, <see cref="LapUsageTracker"/> what
/// each lap uses, <see cref="LapPaceTracker"/> the lap averages and all-time best and
/// <see cref="PitLossTracker"/> what a stop costs) — then publishes the latest value into a buffer the UI drains at ~30Hz
/// (a decoupled latest-value handoff, not a per-frame UI callback). Avalonia-free, so
/// it is unit- and headless-testable; the synchronous <see cref="Step"/> exposes one
/// loop iteration for deterministic tests.
/// </summary>
/// <remarks>
/// <b>Single owner.</b> Every source mutation (Connect/TryRead/Disconnect) happens on
/// the reader thread; <see cref="Dispose"/> cancels the loop, joins the thread, and
/// only then disposes the source — so the source is never touched concurrently. The
/// UI thread only ever reads the volatile <see cref="Snapshot"/>.
/// </remarks>
public sealed class TelemetryEngine : IDisposable
{
    private readonly ITelemetrySource _source;
    private readonly EngineOptions _options;
    private readonly Func<DateTimeOffset> _clock;
    private readonly RateMeter _rate;
    private readonly DeltaTracker _delta = new();
    private readonly SectorBestsTracker _sectorBests = new();
    private readonly GapTracker _gaps = new();
    private readonly LapUsageTracker _usage = new();
    private readonly LapPaceTracker _pace = new();
    private readonly PitLossTracker _pitLoss = new();
    private readonly CancellationTokenSource _cts = new();

    private Thread? _thread;
    private int _started;
    private int _disposed;
    private int _manualReferenceRequested;

    // A box rather than the reference itself, because null is a meaningful request here
    // ("go back to the session best") and has to be distinguishable from "nothing asked".
    private StrongBox<DeltaReference?>? _planReferenceRequest;

    // Boxed for the same reason: null ("history has nothing here") is a request too.
    private StrongBox<StoredLapFigures?>? _storedFiguresRequest;
    private EngineSnapshot _snapshot;
    private TelemetryConnectionState _prevState = TelemetryConnectionState.Disconnected;

    // The last frame the engine published with delta augmentation applied. Held and
    // re-published on every non-read path (no-new-frame, reconnect, fault) so the UI
    // keeps the computed Delta/TargetLapTime between source updates instead of
    // flickering to the raw adapter frame's zeros. Reader-thread-owned.
    private TelemetryFrame _lastAugmented;

    public TelemetryEngine(ITelemetrySource source, EngineOptions? options = null, Func<DateTimeOffset>? clock = null)
    {
        this._source = source ?? throw new ArgumentNullException(nameof(source));
        this._options = options ?? new EngineOptions();
        this._clock = clock ?? (() => DateTimeOffset.UtcNow);
        this._rate = new RateMeter(this._options.RateSmoothing);
        this._lastAugmented = source.Current;
        this._snapshot = new EngineSnapshot { Frame = this._lastAugmented, Status = source.Status, Hz = 0 };
    }

    /// <summary>The wrapped source's display name.</summary>
    public string SourceName => this._source.Name;

    /// <summary>The latest consistent snapshot. Never null; safe to read from any thread.</summary>
    public EngineSnapshot Snapshot => Volatile.Read(ref this._snapshot);

    /// <summary>
    /// Requests that the reader thread pin the currently adopted delta reference.
    /// Safe to call from UI/input threads; the tracker itself remains single-owner.
    /// </summary>
    public void RequestManualReference() =>
        Interlocked.Exchange(ref this._manualReferenceRequested, 1);

    /// <summary>
    /// Requests that the reader thread measure against <paramref name="reference"/> — the lap
    /// the driver's plan targets (#189) — or against the session best again when it is null.
    /// Safe to call from the UI thread; the tracker stays single-owner.
    /// <para>
    /// <b>When</b> a target changes is decided by the caller, at the start/finish line. This
    /// only carries the decision across the thread boundary; a request that arrives mid-lap is
    /// applied mid-lap.
    /// </para>
    /// </summary>
    public void RequestPlanReference(DeltaReference? reference) =>
        Interlocked.Exchange(ref this._planReferenceRequest, new StrongBox<DeltaReference?>(reference));

    /// <summary>
    /// Hands the reader thread what lap history holds for the context being driven (the all-time
    /// best and the usual fuel per lap, looked up outside the telemetry loop), or null when it
    /// holds nothing. Safe to call from any thread; the trackers stay single-owner.
    /// </summary>
    public void RequestStoredFigures(StoredLapFigures? figures) =>
        Interlocked.Exchange(ref this._storedFiguresRequest, new StrongBox<StoredLapFigures?>(figures));

    /// <summary>
    /// Connect synchronously (so the first paint reflects the real link state) and
    /// start the background reader. Idempotent: a second call is a no-op. No-op after
    /// <see cref="Dispose"/>.
    /// </summary>
    public void Start()
    {
        if (Volatile.Read(ref this._disposed) == 1)
        {
            return;
        }

        if (Interlocked.CompareExchange(ref this._started, 1, 0) != 0)
        {
            return;
        }

        this.SafeConnect();
        this.Publish(this._lastAugmented, this._source.Status, 0);

        this._thread = new Thread(this.RunLoop)
        {
            IsBackground = true,
            Name = "Sprint.TelemetryEngine.Reader"
        };
        this._thread.Start();
    }

    public void Dispose()
    {
        if (Interlocked.CompareExchange(ref this._disposed, 1, 0) != 0)
        {
            return;
        }

        this._cts.Cancel();

        Thread? thread = this._thread;
        bool joined = thread is null || !thread.IsAlive || thread.Join(TimeSpan.FromSeconds(2));

        // Only dispose the source once the reader thread has actually exited, so the
        // source is never touched concurrently (the single-owner invariant). On a join
        // timeout (a pathological blocking source), the cancelled reader's loop-exit
        // Disconnect releases the link best-effort; we accept that over racing Dispose
        // against an in-flight TryRead (which could fault the underlying handle).
        if (joined)
        {
            try
            {
                this._source.Dispose();
            }
            catch
            {
                // Terminal cleanup must never throw.
            }

            this._cts.Dispose();
        }
    }

    private void RunLoop()
    {
        CancellationToken token = this._cts.Token;
        while (!token.IsCancellationRequested)
        {
            // Step is contracted never-throw (it self-publishes Faulted on an
            // unexpected error), so a bad frame can never tear down this thread —
            // even one a ReadFrame/Connect throws past the adapter's narrow catch list.
            TimeSpan wait = this.WaitFor(this.Step(this._clock()));

            if (token.IsCancellationRequested)
            {
                break;
            }

            token.WaitHandle.WaitOne(wait);
        }

        try
        {
            this._source.Disconnect();
        }
        catch
        {
            // Best-effort cleanup as the loop exits.
        }
    }

    /// <summary>Maps a step outcome to its pacing. ReadFrame paces by
    /// <see cref="EngineOptions.PollInterval"/> (never zero) so an always-ready source
    /// can't busy-spin a core; only an unestablished link idles for the reconnect interval.</summary>
    internal TimeSpan WaitFor(StepOutcome outcome) =>
        outcome == StepOutcome.Reconnecting ? this._options.ReconnectInterval : this._options.PollInterval;

    /// <summary>
    /// Performs exactly one acquisition iteration and publishes a fresh snapshot.
    /// Internal so tests can drive connect/read/reconnect/delta deterministically with
    /// an injected clock, without spinning a real thread. Contracted <b>never-throw</b>:
    /// any unexpected error is surfaced as a Faulted snapshot (US17).
    /// </summary>
    internal StepOutcome Step(DateTimeOffset now)
    {
        try
        {
            return this.StepCore(now);
        }
        catch (Exception ex)
        {
            this.PublishFault(ex);
            return StepOutcome.Reconnecting;
        }
    }

    private StepOutcome StepCore(DateTimeOffset now)
    {
        if (Interlocked.Exchange(ref this._manualReferenceRequested, 0) != 0)
        {
            this._delta.SetManualReference();
        }

        if (Interlocked.Exchange(ref this._planReferenceRequest, null) is { } request)
        {
            this._delta.SetPlanReference(request.Value);
        }

        if (Interlocked.Exchange(ref this._storedFiguresRequest, null) is { } stored)
        {
            this._pace.SetStoredFigures(stored.Value);
            this._usage.SetStoredFigures(stored.Value);
        }

        TelemetryStatus status = this._source.Status;
        TelemetryConnectionState state = status.State;

        if (state == TelemetryConnectionState.Connected)
        {
            this._prevState = state;
            if (this._source.TryRead(out TelemetryFrame? frame))
            {
                this._rate.Sample(now);
                this._lastAugmented = this.Augment(frame);
                this.Publish(this._lastAugmented, this._source.Status, this._rate.Hz);
                return StepOutcome.ReadFrame;
            }

            // Link is live but no new frame yet: hold the last good (augmented) frame, so
            // the computed delta survives the quiet tick. Do NOT reset the delta tracker —
            // the lap is continuous, just momentarily quiet.
            this.Publish(this._lastAugmented, this._source.Status, this._rate.Hz);
            return StepOutcome.NoFrame;
        }

        // Not connected. Reset the rate meter only on the edge into a non-live state so
        // a recovered link doesn't fold the outage gap into its first measured Hz. The
        // delta tracker is intentionally NOT reset here — it self-resets on a real
        // session/track/lap discontinuity (see DeltaTracker), so a transient
        // Faulted-while-open hiccup does not discard the reference lap.
        if (this._prevState == TelemetryConnectionState.Connected)
        {
            this._rate.Reset();
        }

        this._prevState = state;

        if (state == TelemetryConnectionState.Connecting)
        {
            // A connect is already in progress; don't re-enter it.
            this.Publish(this._lastAugmented, status, 0);
            return StepOutcome.NoFrame;
        }

        // Disconnected / WaitingForGame / Unsupported / PermissionDenied / Faulted:
        // attempt a (re)connect. Connect is idempotent and never-throws for recoverable
        // failures (it reflects them in Status).
        this.SafeConnect();
        TelemetryStatus after = this._source.Status;
        if (after.State == TelemetryConnectionState.Connected)
        {
            // Reached a live link — read on the very next iteration (no reconnect idle).
            this.Publish(this._lastAugmented, after, this._rate.Hz);
            return StepOutcome.JustConnected;
        }

        this.Publish(this._lastAugmented, after, 0);
        return StepOutcome.Reconnecting;
    }

    // Every enricher in turn; each returns a with-copy and never touches the source's frame.
    private TelemetryFrame Augment(TelemetryFrame frame)
    {
        TelemetryFrame augmented = Spotter.Augment(this._sectorBests.Augment(this._delta.Augment(frame)));
        augmented = this._gaps.Augment(augmented);
        augmented = this._usage.Augment(augmented);
        augmented = this._pace.Augment(augmented);
        return this._pitLoss.Augment(augmented);
    }

    private void SafeConnect()
    {
        if (Volatile.Read(ref this._disposed) == 1)
        {
            return;
        }

        try
        {
            this._source.Connect();
        }
        catch (ObjectDisposedException)
        {
            // Racing a dispose; nothing to do.
        }
        catch (Exception ex)
        {
            // Connect is contracted never-throw for recoverable failures; this is
            // defense-in-depth for US17 so a misbehaving adapter can't crash startup.
            this.PublishFault(ex);
        }
    }

    private void Publish(TelemetryFrame frame, TelemetryStatus status, double hz) =>
        Volatile.Write(ref this._snapshot, new EngineSnapshot { Frame = frame, Status = status, Hz = hz });

    private void PublishFault(Exception ex)
    {
        TelemetryStatus status = new TelemetryStatus
        {
            State = TelemetryConnectionState.Faulted,
            SourceName = this._source.Name,
            Detail = ex.Message,
            LastFrameValid = false,
            InvalidReason = ex.Message
        };

        Volatile.Write(ref this._snapshot, new EngineSnapshot { Frame = this._lastAugmented, Status = status, Hz = 0 });
    }
}

/// <summary>The result of one <see cref="TelemetryEngine.Step"/> iteration, used to pace the loop.</summary>
internal enum StepOutcome
{
    /// <summary>A fresh frame was read and published.</summary>
    ReadFrame,

    /// <summary>Link live but no new frame; last good frame held.</summary>
    NoFrame,

    /// <summary>A (re)connect just reached a live link; read immediately next iteration.</summary>
    JustConnected,

    /// <summary>No link established; idle for the reconnect interval before probing again.</summary>
    Reconnecting
}
