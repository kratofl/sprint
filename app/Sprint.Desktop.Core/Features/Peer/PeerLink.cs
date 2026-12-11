using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Sprint.Contracts;
using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Features.Live;
using Sprint.Desktop.Features.PitWall;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Desktop.Features.Sharing;
using Sprint.Desktop.Runtime;

namespace Sprint.Desktop.Features.Peer;

/// <summary>Where a live link is. Crosses the wire by name.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeerLinkPhase>))]
public enum PeerLinkPhase
{
    Off,

    /// <summary>Opening the socket and asking STUN for this PC's public address.</summary>
    Preparing,

    /// <summary>Driver: the invite code is ready; waiting for the engineer's reply to be pasted.</summary>
    Inviting,

    /// <summary>Engineer: the reply code is ready; probing the driver until the driver pastes it.</summary>
    Joining,

    /// <summary>Driver: the reply was pasted; probing the engineer.</summary>
    Connecting,

    Connected,

    /// <summary>Was connected, but nothing arrived for a few seconds. Probing to get the path back.</summary>
    Interrupted,

    /// <summary>The link never came up. <see cref="PeerLinkState.Detail"/> says why.</summary>
    Failed,

    /// <summary>The link was up and is over: the peer left or the connection was lost.</summary>
    Ended,
}

/// <summary>How the connected packets travel. Crosses the wire by name.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeerPath>))]
public enum PeerPath
{
    /// <summary>Both PCs are on the same network.</summary>
    LocalNetwork,

    /// <summary>Over the internet, through both routers (NAT hole punching).</summary>
    Ipv4,

    /// <summary>Over the internet by IPv6, without NAT.</summary>
    Ipv6,
}

/// <summary>What the STUN answers say about this PC's router. Crosses the wire by name.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeerReachability>))]
public enum PeerReachability
{
    /// <summary>Only one STUN server answered, so the router's behaviour is unknown.</summary>
    Unknown,

    /// <summary>Two servers saw the same public port: the router keeps one port per socket, so direct links work.</summary>
    Open,

    /// <summary>Two servers saw different ports: the router picks a port per destination, so direct links mostly fail.</summary>
    Strict,

    /// <summary>No STUN server answered: only the same network or IPv6 can work.</summary>
    LocalOnly,
}

/// <summary>How a connected link is doing. Rates and loss cover the last second.</summary>
public sealed record PeerLinkHealth(PeerPath Path, int? RoundTripMs, double SampleRate, double? LossPercent);

/// <summary>
/// The live link as Settings and the Live link page show it. Which fields are set depends on
/// <see cref="Phase"/>: <see cref="Code"/> while inviting or joining, <see cref="Health"/> and
/// <see cref="Session"/> while connected or interrupted (<see cref="Peer"/> too, once heard), <see cref="Latest"/> and
/// <see cref="PitWall"/> on the engineer's side only, <see cref="SharedPlan"/> on the driver's,
/// <see cref="Detail"/> once failed or ended.
/// </summary>
public sealed record PeerLinkState
{
    public static readonly PeerLinkState Off = new();

    public PeerLinkPhase Phase { get; init; } = PeerLinkPhase.Off;

    public PeerRole? Role { get; init; }

    /// <summary>The code this PC shows: the invite (driver) or the reply (engineer).</summary>
    public string? Code { get; init; }

    public PeerReachability Reachability { get; init; } = PeerReachability.Unknown;

    public string? Detail { get; init; }

    public PeerLinkHealth? Health { get; init; }

    /// <summary>The session being driven, or null while the driver is not on track.</summary>
    public LiveTarget? Session { get; init; }

    /// <summary>The newest telemetry sample from the driver.</summary>
    public LiveSample? Latest { get; init; }

    /// <summary>The other side's Sprint while connected; null until its first ping arrives.</summary>
    public PeerBuild? Peer { get; init; }

    /// <summary>Whether the driver shares the session plan with the engineer (the setting, whatever the phase).</summary>
    public bool SharingPlan { get; init; }

    /// <summary>Driver: the plan the session planner holds active, which sharing sends; null without one.</summary>
    public PeerSharedPlan? SharedPlan { get; init; }

    /// <summary>Engineer: the pit wall, once the driver's first board arrived.</summary>
    public PitWallState? PitWall { get; init; }

    /// <summary>The engineer's radio to the driver while connected or interrupted (<see cref="PeerRadioState"/>); null otherwise.</summary>
    public PeerRadioState? Radio { get; init; }
}

/// <summary>How the other side's build compares with this one's, by what their links carry. Crosses the wire by name.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeerBuildMatch>))]
public enum PeerBuildMatch
{
    Same,

    /// <summary>The peer's link carries less: it needs to update Sprint for all of it.</summary>
    PeerOlder,

    /// <summary>The peer's link carries more: this PC needs to update Sprint for all of it.</summary>
    PeerNewer,
}

/// <summary>The other side's Sprint, as its pings tell it. <see cref="App"/> is null for builds that do not say.</summary>
public sealed record PeerBuild(string? App, PeerBuildMatch Match)
{
    private const int MaxApp = 32;

    /// <summary>
    /// From a ping's fields, which the peer controls: a ping without a level is from a build before
    /// levels (1); the version is shown only when short and printable, without its "+sha" part.
    /// </summary>
    public static PeerBuild Of(int? level, string? app)
    {
        int theirs = Math.Max(1, level ?? 1);
        string? shown = app?.Split('+')[0].Trim();
        if (string.IsNullOrEmpty(shown) || shown.Length > MaxApp || shown.Any(char.IsControl))
            shown = null;
        PeerBuildMatch match = theirs == PeerLinkRules.Level ? PeerBuildMatch.Same
            : theirs < PeerLinkRules.Level ? PeerBuildMatch.PeerOlder
            : PeerBuildMatch.PeerNewer;
        return new PeerBuild(shown, match);
    }
}

/// <summary>The link's timings, apart from any socket or clock.</summary>
public static class PeerLinkRules
{
    /// <summary>
    /// What this build's link carries. Raise it when one side starts needing something an older
    /// peer does not send: 1 the telemetry (builds that put no level in their pings), 2 the pit wall,
    /// 3 its flags, penalties and race control (session phase and clock, sector yellows, each car's
    /// blue flag, penalties and finish), 4 the shared plan's race fuel (<c>raceFuel</c>, the stint tile),
    /// 5 the engineer's radio (<c>radio</c>, <c>radioAnswer</c>), 6 the radio's fuel target
    /// (<c>targetFuelPerLap</c>).
    /// </summary>
    public const int Level = 6;

    /// <summary>The first level that understands the engineer's radio.</summary>
    public const int RadioLevel = 5;

    /// <summary>The first level that puts the radio's fuel target on the dash; older drivers show only its text.</summary>
    public const int FuelTargetLevel = 6;

    /// <summary>The longest the worker waits between steps; a new sample or packet steps it at once (timeouts, probes, pings).</summary>
    public static readonly TimeSpan Step = TimeSpan.FromMilliseconds(50);

    /// <summary>Probes to every candidate while connecting.</summary>
    public static readonly TimeSpan Probe = TimeSpan.FromMilliseconds(250);

    /// <summary>Keepalive and round trip once connected; also how often the driver repeats the session.</summary>
    public static readonly TimeSpan Ping = TimeSpan.FromSeconds(1);

    /// <summary>How often the driver sends the pit wall board (session, field and car).</summary>
    public static readonly TimeSpan Board = TimeSpan.FromMilliseconds(500);

    /// <summary>
    /// How often, at most, the driver sends what moves between boards (<see cref="PitWallMoves"/>): every
    /// telemetry frame, about 30 a second. A little under the frame spacing, so a late step does not skip one.
    /// </summary>
    public static readonly TimeSpan Moves = TimeSpan.FromMilliseconds(25);

    /// <summary>How often the driver sends the cars around it.</summary>
    public static readonly TimeSpan Radar = TimeSpan.FromMilliseconds(100);

    /// <summary>How often the driver repeats the shared plan, and the target lap, when they did not change.</summary>
    public static readonly TimeSpan PlanRepeat = TimeSpan.FromSeconds(5);

    public static readonly TimeSpan TargetRepeat = TimeSpan.FromSeconds(10);

    public static readonly TimeSpan StunRetry = TimeSpan.FromMilliseconds(500);

    /// <summary>How long STUN may take before the code is made with what answered.</summary>
    public static readonly TimeSpan StunWait = TimeSpan.FromMilliseconds(1500);

    /// <summary>
    /// While a code waits to be pasted, STUN is asked again this often, so the router keeps the
    /// public port the code carries (idle UDP mappings expire in as little as 30 seconds).
    /// </summary>
    public static readonly TimeSpan StunRefresh = TimeSpan.FromSeconds(15);

    /// <summary>A code is good for this long; after it, start again.</summary>
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);

    /// <summary>How long the driver probes after pasting the reply before giving up.</summary>
    public static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(30);

    /// <summary>Silence that marks a connected link interrupted.</summary>
    public static readonly TimeSpan Quiet = TimeSpan.FromSeconds(5);

    /// <summary>How long an interrupted link keeps trying before it ends.</summary>
    public static readonly TimeSpan Lost = TimeSpan.FromSeconds(60);

    /// <summary>How the packets travel, judged by the address they arrive from.</summary>
    public static PeerPath PathOf(IPEndPoint remote) =>
        remote.AddressFamily == AddressFamily.InterNetworkV6 ? PeerPath.Ipv6
        : PeerAddresses.IsPrivateIpv4(remote.Address) || IPAddress.IsLoopback(remote.Address) ? PeerPath.LocalNetwork
        : PeerPath.Ipv4;

    /// <summary>What the public addresses STUN reported say about the router.</summary>
    public static PeerReachability ReachabilityOf(IReadOnlyList<IPEndPoint> mapped) => mapped.Count switch
    {
        0 => PeerReachability.LocalOnly,
        1 => PeerReachability.Unknown,
        _ => mapped.All(endpoint => endpoint.Equals(mapped[0])) ? PeerReachability.Open : PeerReachability.Strict,
    };

    /// <summary>
    /// The candidates a code carries, most likely first: the public address STUN saw, then global
    /// IPv6 and private IPv4 addresses on <paramref name="port"/>. Capped at <see cref="PeerCode.MaxCandidates"/>.
    /// </summary>
    public static IReadOnlyList<IPEndPoint> Candidates(IReadOnlyList<IPEndPoint> mapped, IReadOnlyList<IPAddress> local, int port, bool ipv6)
    {
        IEnumerable<IPEndPoint> reflexive = mapped.Distinct().Take(2);
        IEnumerable<IPEndPoint> v6 = ipv6 ? local.Where(PeerAddresses.IsGlobalIpv6).Distinct().Take(2).Select(address => new IPEndPoint(address, port)) : [];
        IEnumerable<IPEndPoint> v4 = local.Where(PeerAddresses.IsPrivateIpv4).Distinct().Take(3).Select(address => new IPEndPoint(address, port));
        return [.. reflexive.Concat(v6).Concat(v4).Take(PeerCode.MaxCandidates)];
    }
}

/// <summary>
/// A live link between two desktops over the internet, with no server in between. The driver's PC
/// sends its telemetry straight to the engineer's.
/// <para>
/// Setting it up: the driver creates an invite code, the engineer pastes it and gets a reply code,
/// the driver pastes that. Each code carries its sender's public key and addresses, so both PCs
/// can then fire packets at each other at once, which opens both routers (UDP hole punching).
/// Packets are sealed with keys only the two codes produce (<see cref="PeerChannel"/>).
/// </para>
/// <para>
/// Threads: commands call <see cref="Invite"/>, <see cref="TryJoin"/>, <see cref="TryComplete"/>
/// and <see cref="Close"/>; the telemetry loop calls <see cref="Update"/> and <see cref="Observe"/>.
/// All of them only queue or set fields. One worker calls <see cref="Step"/>, which owns the
/// socket and every per-link field, and publishes <see cref="State"/>. It steps at least every
/// <see cref="PeerLinkRules.Step"/>, and at once when a sample is taken or a packet arrives, so a
/// sample neither waits to be sent nor, on the engineer's side, to be read.
/// </para>
/// <para>
/// Beside the samples the driver sends the engineer's pit wall: a board twice a second, radar ten
/// times a second and, while <see cref="SetSharePlan"/> allows it, the plan <paramref name="share"/>
/// offers and its target lap. Those exceed a datagram, so they travel as <see cref="PeerBlobs"/>.
/// </para>
/// <para>
/// The other way, the engineer's radio (<see cref="TrySendRadio"/>): short messages and new target
/// laps for the driver's wheel, each sent again until the driver's PC answers how it ended
/// (<see cref="RadioOutbox"/>, <see cref="RadioInbox"/>).
/// </para>
/// </summary>
/// <param name="share">
/// What the session planner offers for the newest frame, and whether the driver shares it (the
/// offer is still asked for while not, to name the plan on the Live link page); null shares no plan.
/// </param>
public sealed class PeerLink(
    OpenPeerSocket open,
    ResolveStunServers resolveStun,
    LocalAddresses localAddresses,
    ILog? log = null,
    Func<TelemetryFrame?, bool, PitWallShare?>? share = null)
{
    private const int MaxBufferedSamples = 40;

    private readonly ILog _log = log ?? NullLog.Instance;
    private readonly ConcurrentQueue<Request> _requests = new();
    private readonly Lock _bufferGate = new();
    private readonly List<LiveSample> _buffer = [];
    private readonly LiveSampleGate _gate = new(LiveSampleGate.Link);

    // Released by a new sample or packet; the worker waits on it between steps. At most one
    // release is pending, so a burst of packets is one extra step, not one each.
    private readonly SemaphoreSlim _wake = new(0, 1);

    // Written by the telemetry loop, read by the worker.
    private volatile LiveTarget? _target;
    private volatile TelemetryFrame? _frame;

    /// <summary>Follows every frame, so no lockup falls between two boards; the worker reads <see cref="_flatSpots"/>.</summary>
    private readonly FlatSpotTracker _flatSpotTracker = new();
    private volatile IReadOnlyList<FlatSpot> _flatSpots = [];
    private long _lastFrameTicks;

    // Written by a command, read by the worker.
    private volatile bool _sharePlan = true;

    // Written by the worker, read by the other threads.
    private volatile PeerLinkState _state = PeerLinkState.Off;
    private volatile bool _sharing;
    private volatile PitWallAccumulator? _pitWall;
    private long _inviteLinkId;

    // Worker only. A link exists while it holds a socket; once it failed or ended, only the
    // state it ended in remains, for the page to show until the next start or close.
    private Link? _link;
    private PeerLinkState? _over;
    private DateTimeOffset _stepAt;

    public PeerLinkState State => this._state;

    /// <summary>Starts a new link as the driver; any current link is closed first.</summary>
    public void Invite() => this._requests.Enqueue(new InviteRequest());

    /// <summary>Starts a new link as the engineer from the driver's pasted invite.</summary>
    public bool TryJoin(string? text, out string error)
    {
        if (!PeerCode.TryParse(text, out PeerCode? code, out error) || code is null)
            return false;
        if (code.Kind != PeerCodeKind.Invite)
        {
            error = "That is a reply code. Paste the invite the driver sent you.";
            return false;
        }

        this._requests.Enqueue(new JoinRequest(code));
        return true;
    }

    /// <summary>Connects the driver's open invite with the engineer's pasted reply.</summary>
    public bool TryComplete(string? text, out string error)
    {
        if (!PeerCode.TryParse(text, out PeerCode? code, out error) || code is null)
            return false;
        if (code.Kind != PeerCodeKind.Reply)
        {
            error = "That is an invite code. Paste the reply your engineer sent back.";
            return false;
        }

        if (this._state.Phase != PeerLinkPhase.Inviting)
        {
            error = "There is no open invite. Create one first.";
            return false;
        }

        if (unchecked((ulong)Interlocked.Read(ref this._inviteLinkId)) != code.LinkId)
        {
            error = "This reply answers a different invite. Send your engineer the current invite.";
            return false;
        }

        this._requests.Enqueue(new CompleteRequest(code));
        return true;
    }

    /// <summary>Ends the link, telling the peer, or clears a failed or ended one.</summary>
    public void Close() => this._requests.Enqueue(new CloseRequest());

    /// <summary>Whether the driver shares the session plan and its target lap. On until switched off.</summary>
    public void SetSharePlan(bool share) => this._sharePlan = share;

    /// <summary>
    /// Engineer: sends the driver a radio message, optionally with a new target lap (seconds) or fuel per
    /// lap (litres). Refused unless this PC is the linked engineer, the text and targets are ones the
    /// driver can be shown, and a fuel target goes to a driver's Sprint that puts it on the dash.
    /// </summary>
    public bool TrySendRadio(string? text, double? targetLapSeconds, double? targetFuelPerLapLiters, out string error)
    {
        if (this._state is not { Role: PeerRole.Engineer, Phase: PeerLinkPhase.Connected or PeerLinkPhase.Interrupted })
        {
            error = "Link to a driver first.";
            return false;
        }

        if (this._state.Radio is { CanSend: false })
        {
            error = "The driver needs to update Sprint to get radio messages.";
            return false;
        }

        if (!RadioRules.TryText(text, out string clean, out error))
            return false;
        if (targetLapSeconds is { } target && !RadioRules.IsTargetLap(target))
        {
            error = $"A target lap is {RadioRules.MinTargetLap:0} to {RadioRules.MaxTargetLap:0} seconds.";
            return false;
        }

        if (targetFuelPerLapLiters is { } fuel)
        {
            if (!RadioRules.IsTargetFuel(fuel))
            {
                error = string.Create(CultureInfo.InvariantCulture, $"A fuel target is {RadioRules.MinTargetFuel} to {RadioRules.MaxTargetFuel:0} litres a lap.");
                return false;
            }

            if (this._state.Radio is { CanSendFuel: false })
            {
                error = "The driver needs to update Sprint to get a fuel target on their dash.";
                return false;
            }
        }

        this._requests.Enqueue(new RadioRequest(clean, targetLapSeconds, targetFuelPerLapLiters));
        this.Wake();
        return true;
    }

    /// <summary>Driver: a wheel button was pressed while a radio message showed, so it was seen.</summary>
    public void AcknowledgeRadio()
    {
        this._requests.Enqueue(new AcknowledgeRequest());
        this.Wake();
    }

    /// <summary>Engineer: what moved since the newest board; empty without a link or fresh moves.</summary>
    public PitWallMoves Moves() => this._pitWall?.Moves(DateTimeOffset.UtcNow) ?? PitWallMoves.Empty;

    /// <summary>Engineer: one lap's traces for the pit wall; empty when there is no such lap or no link.</summary>
    public PitWallTrace Trace(PitWallTraceLap lap) => this._pitWall?.Trace(lap) ?? PitWallTrace.Empty;

    /// <summary>The recorder's open session, every telemetry tick: what the driver is sharing.</summary>
    public void Update(LapHistorySession? openSession)
    {
        LiveTarget? target = openSession is null ? null : LiveUplinkRules.TargetOf(openSession);
        if (this._target?.SessionKey != target?.SessionKey)
            this._gate.Reset();
        if (this._target != target)
            this._target = target;
    }

    /// <summary>
    /// A new telemetry frame. Cheap: notes the time, follows the tyres' flat spots and, while sharing,
    /// keeps a sample at up to 33 Hz and wakes the worker to send it.
    /// </summary>
    public void Observe(TelemetryFrame frame)
    {
        this._frame = frame;
        this._flatSpots = this._flatSpotTracker.Update(frame);
        Interlocked.Exchange(ref this._lastFrameTicks, frame.Timestamp.UtcTicks);
        if (!this._sharing || this._target is null || !this._gate.Admit(frame.Timestamp))
            return;

        LiveSample sample = LiveSample.FromFrame(frame);
        lock (this._bufferGate)
        {
            if (this._buffer.Count >= MaxBufferedSamples)
                this._buffer.RemoveAt(0);
            this._buffer.Add(sample);
        }

        this.Wake();
    }

    /// <summary>One worker step at <paramref name="now"/>: applies requests, reads the socket, sends what is due and publishes the state.</summary>
    public void Step(DateTimeOffset now)
    {
        this._stepAt = now;
        while (this._requests.TryDequeue(out Request? request))
            this.Apply(request, now);

        if (this._link is { } link)
        {
            if (link.Role == PeerRole.Driver)
                this.LookAtPlan(link, now);
            this.Receive(link, now);
            if (this._link == link)
                this.Advance(link, now);
        }

        this.Share();
        this.Publish();
    }

    /// <summary>
    /// Steps whenever a sample or packet wakes it, and at least every <see cref="PeerLinkRules.Step"/>,
    /// until <paramref name="stop"/>; then closes the link, telling the peer.
    /// </summary>
    public async Task RunAsync(CancellationToken stop)
    {
        try
        {
            while (true)
            {
                await this._wake.WaitAsync(PeerLinkRules.Step, stop).ConfigureAwait(false);
                try
                {
                    this.Step(DateTimeOffset.UtcNow);
                }
                catch (Exception ex)
                {
                    this._log.Warn("Live link step failed", ex);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Expected on shutdown.
        }

        this.Shut();
        this.Publish();
    }

    /// <summary>Steps the worker now rather than at its next timeout. Safe from any thread.</summary>
    private void Wake()
    {
        try
        {
            if (this._wake.CurrentCount == 0)
                this._wake.Release();
        }
        catch (SemaphoreFullException)
        {
            // Another thread released it first; one pending step is enough.
        }
    }

    private void Apply(Request request, DateTimeOffset now)
    {
        switch (request)
        {
            case InviteRequest:
                this.Shut();
                this.Start(PeerRole.Driver, BinaryPrimitives.ReadUInt64BigEndian(RandomNumberGenerator.GetBytes(8)), invite: null, now);
                break;
            case JoinRequest join:
                this.Shut();
                this.Start(PeerRole.Engineer, join.Invite.LinkId, join.Invite, now);
                break;
            case CompleteRequest complete when this._link is { Role: PeerRole.Driver, Phase: PeerLinkPhase.Inviting } link && link.Id == complete.Reply.LinkId:
                link.Channel = link.Keys.Agree(complete.Reply.PublicKey, link.Id, PeerRole.Driver);
                link.PeerCandidates = complete.Reply.Candidates;
                link.Enter(PeerLinkPhase.Connecting, now);
                break;
            case CloseRequest:
                this.Shut();
                break;
            case RadioRequest radio when this._link is { Outbox: { } outbox }:
                outbox.Add(radio.Text, radio.TargetLapSeconds, radio.TargetFuelPerLapLiters, now);
                break;
            case AcknowledgeRequest when this._link is { Inbox: { } inbox, Remote: { } remote } link:
                foreach (long id in inbox.Acknowledge(now))
                    this.Send(link, new PeerRadioAnswer(id, RadioDelivery.Seen), remote);
                break;
        }
    }

    private void Start(PeerRole role, ulong id, PeerCode? invite, DateTimeOffset now)
    {
        IPeerSocket socket;
        try
        {
            socket = open(this.Wake);
        }
        catch (SocketException ex)
        {
            this._log.Warn("Live link could not open a UDP socket", ex);
            this._over = new PeerLinkState
            {
                Phase = PeerLinkPhase.Failed,
                Role = role,
                Detail = "Sprint could not open a network port for the link. Check your firewall and try again.",
            };
            return;
        }

        Link link = new(role, id, socket, now) { StunLookup = resolveStun(CancellationToken.None) };
        if (invite is not null)
        {
            link.Channel = link.Keys.Agree(invite.PublicKey, id, PeerRole.Engineer);
            link.PeerCandidates = invite.Candidates;
        }

        this._link = link;
        this._pitWall = link.PitWall;
    }

    /// <summary>Closes the current link: a bye to the peer if one could be reached, then the socket goes.</summary>
    private void Shut()
    {
        if (this._link is { Channel: not null } link)
        {
            // Three times: it is UDP, and a missed bye leaves the peer waiting out the silence.
            foreach (IPEndPoint to in link.Targets())
            {
                for (int attempt = 0; attempt < 3; attempt++)
                    this.Send(link, new PeerBye(), to);
            }
        }

        this._link?.Release();
        this._link = null;
        this._over = null;
        this._pitWall = null;
    }

    /// <summary>Fails or ends the link: the socket and keys go, the state it ended in stays.</summary>
    private void End(Link link, PeerLinkPhase phase, string detail)
    {
        this._over = this.Snapshot(link) with
        {
            Phase = phase,
            Code = null,
            Health = null,
            Session = null,
            Latest = null,
            SharedPlan = null,
            PitWall = null,
            Radio = null,
            Detail = detail,
        };
        link.Release();
        this._link = null;
        this._pitWall = null;
    }

    private void Receive(Link link, DateTimeOffset now)
    {
        while (link.Socket.TryReceive(out PeerDatagram datagram))
        {
            if (Stun.IsMessage(datagram.Data))
            {
                link.AcceptStun(datagram.Data);
                continue;
            }

            if (link.Channel is null || !link.Channel.TryOpen(datagram.Data, out byte[] plaintext, out ulong counter))
                continue;
            if (PeerMessage.Deserialize(plaintext) is not { } message)
                continue;

            this.Heard(link, datagram.From, counter, now);
            this.Handle(link, message, datagram, now);
            if (this._link != link)
                return;
        }
    }

    private void Heard(Link link, IPEndPoint from, ulong counter, DateTimeOffset now)
    {
        // The newest authenticated packet says where the peer is now, so a router that moves the
        // peer to another port mid-session is followed rather than lost.
        link.Remote = from;
        link.LastHeard = now;
        link.Received++;
        link.NewestCounter = counter;
        if (link.Phase is PeerLinkPhase.Joining or PeerLinkPhase.Connecting or PeerLinkPhase.Interrupted)
        {
            if (link.Phase != PeerLinkPhase.Interrupted)
                this._log.Info($"Live link connected as {link.Role}, path {PeerLinkRules.PathOf(from)}");
            link.Enter(PeerLinkPhase.Connected, now);
            link.StartWindow(now, counter);
            link.LastPing = DateTimeOffset.MinValue;
        }
    }

    private void Handle(Link link, PeerMessage message, PeerDatagram datagram, DateTimeOffset now)
    {
        switch (message)
        {
            case PeerPing ping:
                link.Peer = PeerBuild.Of(ping.Level, ping.App);
                link.PeerLevel = Math.Max(1, ping.Level ?? 1);
                long held = Math.Max(0, (long)(now - datagram.ReceivedAt).TotalMilliseconds);
                this.Send(link, new PeerPong(ping.Sent, held), datagram.From);
                break;
            case PeerPong pong:
                // Network time only: from sending the ping to this pong's arrival, less the time
                // the ping waited for the peer's next step.
                long roundTrip = datagram.ReceivedAt.ToUnixTimeMilliseconds() - pong.Sent - pong.Held;
                if (roundTrip is >= 0 and < 60_000)
                    link.RoundTripMs = (int)roundTrip;
                break;
            case PeerSessionMessage session when link.Role == PeerRole.Engineer:
                // The wire does not check a session's fields; one an older or broken peer left out
                // makes it no session, since everything past here reads a LiveTarget as complete.
                link.Session = session.Session is { SessionKey: not null, Game: not null, Track: not null, Car: not null, SessionType: not null } whole ? whole : null;
                break;
            case PeerSampleMessage sample when link.Role == PeerRole.Engineer:
                link.Latest = sample.Sample;
                link.Samples++;
                link.PitWall?.Sample(sample.Sample);
                break;
            case PeerBlobMessage blob when link is { Role: PeerRole.Engineer, PitWall: { } wall }:
                if (link.Blobs.Accept(blob) is { } payload)
                    Unpack(wall, blob.Kind, payload, now);
                break;
            case PeerRadarMessage radar when link is { Role: PeerRole.Engineer, PitWall: { } wall }:
                wall.Radar(PitWallWire.Clean(radar.Cars), now);
                break;
            case PeerRadioMessage radio when link is { Inbox: { } inbox }:
                if (inbox.Receive(radio.Id, radio.Text, radio.TargetLap, radio.TargetFuelPerLap, now) is { } state)
                    this.Send(link, new PeerRadioAnswer(radio.Id, state), datagram.From);
                break;
            case PeerRadioAnswer answer when link is { Outbox: { } outbox }:
                outbox.Answer(answer.Id, answer.State);
                break;
            case PeerBye:
                this.End(
                    link,
                    PeerLinkPhase.Ended,
                    link.Role == PeerRole.Driver ? "Your engineer disconnected." : "The driver ended the link.");
                break;
        }
    }

    private void Advance(Link link, DateTimeOffset now)
    {
        switch (link.Phase)
        {
            case PeerLinkPhase.Preparing:
                this.Prepare(link, now);
                break;
            case PeerLinkPhase.Inviting or PeerLinkPhase.Joining:
                if (now - link.CodeMadeAt > PeerLinkRules.CodeLifetime)
                {
                    this.End(link, PeerLinkPhase.Failed, "The codes expired before you connected. Start again with a new invite.");
                    break;
                }

                link.RefreshStun(now);
                if (link.Phase == PeerLinkPhase.Joining)
                    this.ProbeAll(link, now, PeerLinkRules.Probe);
                break;
            case PeerLinkPhase.Connecting:
                if (now - link.PhaseSince > PeerLinkRules.ConnectTimeout)
                {
                    this._log.Info($"Live link found no direct path (reachability {link.Reachability})");
                    this.End(
                        link,
                        PeerLinkPhase.Failed,
                        "No direct path between your PCs. One of your networks blocks it, or the reply went stale. Try again with fresh codes.");
                    break;
                }

                this.ProbeAll(link, now, PeerLinkRules.Probe);
                break;
            case PeerLinkPhase.Connected:
                if (now - link.LastHeard > PeerLinkRules.Quiet)
                {
                    link.Enter(PeerLinkPhase.Interrupted, now);
                    break;
                }

                this.Stream(link, now);
                break;
            case PeerLinkPhase.Interrupted:
                if (now - link.PhaseSince > PeerLinkRules.Lost)
                {
                    this.End(link, PeerLinkPhase.Ended, "The connection was lost.");
                    break;
                }

                this.ProbeAll(link, now, PeerLinkRules.Ping);
                break;
        }
    }

    /// <summary>Samples are taken only while a driver's link is connected; otherwise any taken are dropped.</summary>
    private void Share()
    {
        this._sharing = this._link is { Role: PeerRole.Driver, Phase: PeerLinkPhase.Connected };
        if (!this._sharing)
        {
            lock (this._bufferGate)
                this._buffer.Clear();
        }
    }

    private void Prepare(Link link, DateTimeOffset now)
    {
        if (!link.StunAsked)
        {
            if (link.StunLookup.IsCompleted)
                link.AskStun(link.StunLookup.IsCompletedSuccessfully ? link.StunLookup.Result : [], now);
            else if (now - link.PhaseSince > PeerLinkRules.StunWait * 2)
                link.AskStun([], now);
            return;
        }

        if (!link.StunSettled(now))
        {
            link.RetryStun(now);
            return;
        }

        link.Reachability = PeerLinkRules.ReachabilityOf(link.Mapped);
        IReadOnlyList<IPEndPoint> candidates = PeerLinkRules.Candidates(link.Mapped, localAddresses(), link.Socket.Port, link.Socket.SupportsIpv6);
        PeerCodeKind kind = link.Role == PeerRole.Driver ? PeerCodeKind.Invite : PeerCodeKind.Reply;
        link.Code = new PeerCode(kind, link.Id, link.Keys.PublicKey, candidates).ToString();
        link.CodeMadeAt = now;
        if (link.Role == PeerRole.Driver)
            Interlocked.Exchange(ref this._inviteLinkId, unchecked((long)link.Id));
        link.Enter(link.Role == PeerRole.Driver ? PeerLinkPhase.Inviting : PeerLinkPhase.Joining, now);
    }

    /// <summary>Pings every place the peer might be, at most once per <paramref name="every"/>.</summary>
    private void ProbeAll(Link link, DateTimeOffset now, TimeSpan every)
    {
        if (now - link.LastProbe < every)
            return;
        link.LastProbe = now;
        foreach (IPEndPoint to in link.Targets())
            this.Send(link, Ping(now), to);
    }

    /// <summary>Connected: keepalive and stats every second, and on the driver's side the session and the buffered samples.</summary>
    private void Stream(Link link, DateTimeOffset now)
    {
        if (link.Remote is not { } remote)
            return;

        LiveTarget? driving = link.Role == PeerRole.Driver ? this.Driving(now) : null;
        bool second = now - link.LastPing >= PeerLinkRules.Ping;
        if (second)
        {
            link.LastPing = now;
            this.Send(link, Ping(now), remote);
            link.CloseWindow(now);
        }

        if (link.Outbox is { } outbox)
        {
            foreach (RadioSent sent in outbox.Due(now))
                this.Send(link, new PeerRadioMessage(sent.Id, sent.Text, sent.TargetLapSeconds, sent.TargetFuelPerLapLiters), remote);
        }

        if (link.Role != PeerRole.Driver)
            return;

        if (second || driving != link.Session)
        {
            link.Session = driving;
            this.Send(link, new PeerSessionMessage(driving), remote);
        }

        List<LiveSample> batch;
        lock (this._bufferGate)
        {
            batch = [.. this._buffer];
            this._buffer.Clear();
        }

        foreach (LiveSample sample in batch)
        {
            this.Send(link, new PeerSampleMessage(sample), remote);
            link.Samples++;
        }

        this.SendPitWall(link, now, remote);
    }

    /// <summary>
    /// Driver: the pit wall's share of the stream. Board, moves and radar only while frames arrive; the
    /// plan and target whenever they change and again every few seconds, so parts lost on the way
    /// are filled in and an engineer who joined late catches up. Not sharing sends null instead.
    /// </summary>
    private void SendPitWall(Link link, DateTimeOffset now, IPEndPoint remote)
    {
        DateTimeOffset lastFrame = new(Interlocked.Read(ref this._lastFrameTicks), TimeSpan.Zero);
        if (this._frame is { } frame && now - lastFrame <= LiveUplinkRules.Idle)
        {
            if (now - link.LastBoard >= PeerLinkRules.Board)
            {
                link.LastBoard = now;
                this.SendBlob(link, "board", link.NextVersion(now), JsonSerializer.SerializeToUtf8Bytes(link.Board.Build(frame, this._flatSpots), PitWallWire.Json), remote);
            }

            if (now - link.LastMoves >= PeerLinkRules.Moves && frame.Timestamp != link.MovesFrame)
            {
                link.LastMoves = now;
                link.MovesFrame = frame.Timestamp;
                this.SendBlob(link, "moves", link.NextVersion(now), JsonSerializer.SerializeToUtf8Bytes(link.Mover.Build(frame, this._flatSpots), PitWallWire.Json), remote);
            }

            if (now - link.LastRadar >= PeerLinkRules.Radar)
            {
                link.LastRadar = now;
                this.Send(link, PeerRadarMessage.Fitting(frame.Session.InCar ? PitWallBoardBuilder.Radar(frame) : []), remote);
            }
        }

        // Only an offer made for sharing goes out: one made while off lacks its race fuel.
        PitWallShare? offer = this._sharePlan && link.OfferSharing ? link.Offer : null;
        string plan = offer?.PlanJson ?? "null";
        if (plan != link.PlanJson)
        {
            link.PlanJson = plan;
            link.PlanVersion = link.NextVersion(now);
            link.LastPlan = DateTimeOffset.MinValue;
        }

        if (now - link.LastPlan >= PeerLinkRules.PlanRepeat)
        {
            link.LastPlan = now;
            this.SendBlob(link, "plan", link.PlanVersion, System.Text.Encoding.UTF8.GetBytes(link.PlanJson), remote);
        }

        // The share hands out the same trace instance until its target changes.
        PitWallTrace? target = offer?.Target;
        if (!ReferenceEquals(target, link.Target) || link.TargetVersion == 0)
        {
            link.Target = target;
            link.TargetVersion = link.NextVersion(now);
            link.LastTarget = DateTimeOffset.MinValue;
        }

        if (now - link.LastTarget >= PeerLinkRules.TargetRepeat)
        {
            link.LastTarget = now;
            this.SendBlob(link, "target", link.TargetVersion, JsonSerializer.SerializeToUtf8Bytes(link.Target, PitWallWire.Json), remote);
        }
    }

    private void SendBlob(Link link, string kind, long version, byte[] payload, IPEndPoint remote)
    {
        foreach (PeerBlobMessage part in PeerBlobs.Split(kind, version, payload))
            this.Send(link, part, remote);
    }

    /// <summary>
    /// Driver, about once a second in any phase, and at once when sharing is switched: what the
    /// planner offers, for the Live link page and the next send.
    /// </summary>
    private void LookAtPlan(Link link, DateTimeOffset now)
    {
        bool sharing = this._sharePlan;
        if (share is null || (now - link.LastPlanLook < PeerLinkRules.Ping && sharing == link.OfferSharing))
            return;
        link.LastPlanLook = now;
        link.OfferSharing = sharing;
        try
        {
            link.Offer = share(this._frame, sharing);
        }
        catch (Exception ex)
        {
            link.Offer = null;
            this._log.Warn("Live link could not read the session plan to share", ex);
        }
    }

    /// <summary>Engineer: a completed blob into the pit wall. A payload that does not read is dropped; the next copy replaces it.</summary>
    private static void Unpack(PitWallAccumulator wall, string kind, byte[] payload, DateTimeOffset now)
    {
        try
        {
            switch (kind)
            {
                case "board" when PitWallWire.ReadBoard(payload) is { } board:
                    wall.Board(board, now);
                    break;
                case "moves" when PitWallWire.ReadMoves(payload) is { } moves:
                    wall.Moves(moves, now);
                    break;
                case "plan":
                    using (JsonDocument plan = JsonDocument.Parse(payload))
                    {
                        if (plan.RootElement.ValueKind is JsonValueKind.Object or JsonValueKind.Null)
                            wall.Plan(plan.RootElement.ValueKind == JsonValueKind.Object ? plan.RootElement.Clone() : null);
                    }

                    break;
                case "target":
                    wall.Target(PitWallWire.ReadTrace(payload));
                    break;
            }
        }
        catch (JsonException)
        {
            // A newer or broken peer; the board, plan or target stays as it was.
        }
    }

    /// <summary>The session being driven: the recorder's open session while frames still arrive.</summary>
    private LiveTarget? Driving(DateTimeOffset now)
    {
        DateTimeOffset lastFrame = new(Interlocked.Read(ref this._lastFrameTicks), TimeSpan.Zero);
        return now - lastFrame <= LiveUplinkRules.Idle ? this._target : null;
    }

    /// <summary>Every ping says what this build's link carries, so the other side can tell when one of them needs an update.</summary>
    private static PeerPing Ping(DateTimeOffset now) => new(now.ToUnixTimeMilliseconds(), PeerLinkRules.Level, BuildInfo.Version);

    private void Send(Link link, PeerMessage message, IPEndPoint to)
    {
        if (link.Channel is { } channel)
            link.Socket.Send(channel.Seal(PeerMessage.Serialize(message)), to);
    }

    private void Publish() => this._state = this._link is { } link
        ? this.Snapshot(link)
        : (this._over ?? PeerLinkState.Off) with { SharingPlan = this._sharePlan };

    private PeerLinkState Snapshot(Link link)
    {
        bool up = link.Phase is PeerLinkPhase.Connected or PeerLinkPhase.Interrupted;
        return new PeerLinkState
        {
            Phase = link.Phase,
            Role = link.Role,
            Code = link.Phase is PeerLinkPhase.Inviting or PeerLinkPhase.Joining ? link.Code : null,
            Reachability = link.Reachability,
            Health = up && link.Remote is { } remote
                ? new PeerLinkHealth(PeerLinkRules.PathOf(remote), link.RoundTripMs, link.SampleRate, link.LossPercent)
                : null,
            Session = up ? link.Session : null,
            Latest = up ? link.Latest : null,
            Peer = up ? link.Peer : null,
            SharingPlan = this._sharePlan,
            SharedPlan = link.Role == PeerRole.Driver && link.Offer is { } offer ? new PeerSharedPlan(offer.PlanId, offer.PlanName) : null,
            PitWall = up ? link.PitWall?.State(this._stepAt) : null,
            Radio = up ? this.RadioOf(link) : null,
        };
    }

    private PeerRadioState RadioOf(Link link) => link.Role == PeerRole.Engineer
        ? new PeerRadioState
        {
            Sent = [.. link.Outbox?.Sent ?? []],
            // Unknown until the driver's first ping says what its link carries.
            CanSend = link.PeerLevel >= PeerLinkRules.RadioLevel,
            CanSendFuel = link.PeerLevel >= PeerLinkRules.FuelTargetLevel,
        }
        : new PeerRadioState
        {
            Received = [.. link.Inbox?.Received ?? []],
            Showing = link.Inbox?.Showing(this._stepAt),
            TargetLapSeconds = link.Inbox?.TargetLapSeconds,
            TargetFuelPerLapLiters = link.Inbox?.TargetFuelPerLapLiters,
        };

    private abstract record Request;

    private sealed record InviteRequest : Request;

    private sealed record JoinRequest(PeerCode Invite) : Request;

    private sealed record CompleteRequest(PeerCode Reply) : Request;

    private sealed record CloseRequest : Request;

    private sealed record RadioRequest(string Text, double? TargetLapSeconds, double? TargetFuelPerLapLiters) : Request;

    private sealed record AcknowledgeRequest : Request;

    /// <summary>One link attempt and everything it owns. Touched by the worker only.</summary>
    private sealed class Link
    {
        private readonly Dictionary<string, IPEndPoint> _stunPending = [];
        private IReadOnlyList<IPEndPoint> _stunServers = [];
        private DateTimeOffset _stunAskedAt;
        private DateTimeOffset _stunLastSent;
        private DateTimeOffset _windowStart;
        private ulong _windowCounter;
        private long _windowReceived;
        private long _windowSamples;
        private long _version;

        public Link(PeerRole role, ulong id, IPeerSocket socket, DateTimeOffset now)
        {
            this.Role = role;
            this.Id = id;
            this.Socket = socket;
            this.PhaseSince = now;
            this.PitWall = role == PeerRole.Engineer ? new PitWallAccumulator() : null;
            this.Outbox = role == PeerRole.Engineer ? new RadioOutbox() : null;
            this.Inbox = role == PeerRole.Driver ? new RadioInbox() : null;
        }

        public PeerRole Role { get; }

        public ulong Id { get; }

        public PeerKeys Keys { get; } = new();

        public IPeerSocket Socket { get; }

        public PeerLinkPhase Phase { get; private set; } = PeerLinkPhase.Preparing;

        public DateTimeOffset PhaseSince { get; private set; }

        public PeerChannel? Channel { get; set; }

        public IReadOnlyList<IPEndPoint> PeerCandidates { get; set; } = [];

        public IPEndPoint? Remote { get; set; }

        public Task<IReadOnlyList<IPEndPoint>> StunLookup { get; init; } = Task.FromResult<IReadOnlyList<IPEndPoint>>([]);

        public bool StunAsked { get; private set; }

        public List<IPEndPoint> Mapped { get; } = [];

        public PeerReachability Reachability { get; set; } = PeerReachability.Unknown;

        public string? Code { get; set; }

        public DateTimeOffset CodeMadeAt { get; set; }

        public DateTimeOffset LastProbe { get; set; } = DateTimeOffset.MinValue;

        public DateTimeOffset LastPing { get; set; } = DateTimeOffset.MinValue;

        public DateTimeOffset LastHeard { get; set; }

        public long Received { get; set; }

        public ulong NewestCounter { get; set; }

        public long Samples { get; set; }

        public int? RoundTripMs { get; set; }

        /// <summary>The other side's build, from its newest ping; null before the first.</summary>
        public PeerBuild? Peer { get; set; }

        /// <summary>The link level the other side's newest ping named; 0 before the first.</summary>
        public int PeerLevel { get; set; }

        public double SampleRate { get; private set; }

        public double? LossPercent { get; private set; }

        public LiveTarget? Session { get; set; }

        public LiveSample? Latest { get; set; }

        /// <summary>Engineer: the pit wall this link fills.</summary>
        public PitWallAccumulator? PitWall { get; }

        public PeerBlobAssembler Blobs { get; } = new();

        /// <summary>Engineer: the radio messages sent this link.</summary>
        public RadioOutbox? Outbox { get; }

        /// <summary>Driver: the radio messages received this link.</summary>
        public RadioInbox? Inbox { get; }

        /// <summary>Driver: builds the boards, remembering start places and the impact lap.</summary>
        public PitWallBoardBuilder Board { get; } = new();

        /// <summary>Driver: builds the moves, carrying the other cars between scores.</summary>
        public PitWallMover Mover { get; } = new();

        /// <summary>Driver: what the planner offered at the last look.</summary>
        public PitWallShare? Offer { get; set; }

        /// <summary>Driver: whether <see cref="Offer"/> was made for sharing, so it carries the race fuel.</summary>
        public bool OfferSharing { get; set; }

        public DateTimeOffset LastPlanLook { get; set; } = DateTimeOffset.MinValue;

        public DateTimeOffset LastBoard { get; set; } = DateTimeOffset.MinValue;

        public DateTimeOffset LastRadar { get; set; } = DateTimeOffset.MinValue;

        public DateTimeOffset LastMoves { get; set; } = DateTimeOffset.MinValue;

        /// <summary>Driver: the timestamp of the frame the last moves came from, so one frame goes out once.</summary>
        public DateTimeOffset MovesFrame { get; set; } = DateTimeOffset.MinValue;

        /// <summary>Driver: the plan payload last sent ("null" while not sharing), its version and when.</summary>
        public string PlanJson { get; set; } = "";

        public long PlanVersion { get; set; }

        public DateTimeOffset LastPlan { get; set; } = DateTimeOffset.MinValue;

        public PitWallTrace? Target { get; set; }

        public long TargetVersion { get; set; }

        public DateTimeOffset LastTarget { get; set; } = DateTimeOffset.MinValue;

        /// <summary>A blob version above every earlier one, also across a restart of this desktop: the clock in ms, or one more.</summary>
        public long NextVersion(DateTimeOffset now)
        {
            this._version = Math.Max(this._version + 1, now.ToUnixTimeMilliseconds());
            return this._version;
        }

        public void Enter(PeerLinkPhase phase, DateTimeOffset now)
        {
            this.Phase = phase;
            this.PhaseSince = now;
        }

        public void Release()
        {
            this.Socket.Dispose();
            this.Channel?.Dispose();
            this.Keys.Dispose();
        }

        /// <summary>Where to probe: the last address the peer was heard from, then every candidate in its code.</summary>
        public IEnumerable<IPEndPoint> Targets() =>
            (this.Remote is { } remote ? [remote] : Array.Empty<IPEndPoint>()).Concat(this.PeerCandidates).Distinct();

        public void AskStun(IReadOnlyList<IPEndPoint> servers, DateTimeOffset now)
        {
            this.StunAsked = true;
            this._stunServers = servers;
            this._stunAskedAt = now;
            this.SendStun(servers, now);
        }

        /// <summary>Done once every server answered, or once the wait is over.</summary>
        public bool StunSettled(DateTimeOffset now) => this._stunPending.Count == 0 || now - this._stunAskedAt > PeerLinkRules.StunWait;

        public void RetryStun(DateTimeOffset now)
        {
            if (now - this._stunLastSent < PeerLinkRules.StunRetry)
                return;
            List<IPEndPoint> unanswered = [.. this._stunPending.Values];
            this._stunPending.Clear();
            this.SendStun(unanswered, now);
        }

        /// <summary>Keeps the router's mapping for this socket alive while a code waits to be pasted.</summary>
        public void RefreshStun(DateTimeOffset now)
        {
            if (now - this._stunLastSent < PeerLinkRules.StunRefresh)
                return;
            this._stunPending.Clear();
            this.SendStun(this._stunServers, now);
        }

        /// <summary>Records a STUN answer to one of this link's questions. Answers after the code was made only kept the mapping alive.</summary>
        public void AcceptStun(byte[] datagram)
        {
            string transaction = Convert.ToHexString(Stun.TransactionId(datagram));
            if (!this._stunPending.Remove(transaction) || this.Code is not null)
                return;
            if (Stun.TryParseBindingSuccess(datagram, out IPEndPoint? mapped) && mapped is not null)
                this.Mapped.Add(mapped);
        }

        public void StartWindow(DateTimeOffset now, ulong counter)
        {
            this._windowStart = now;
            this._windowCounter = counter;
            this._windowReceived = this.Received;
            this._windowSamples = this.Samples;
        }

        /// <summary>Turns the last second's counts into a sample rate and, from the peer's packet counters, a loss.</summary>
        public void CloseWindow(DateTimeOffset now)
        {
            double seconds = (now - this._windowStart).TotalSeconds;
            if (seconds > 0)
                this.SampleRate = Math.Round((this.Samples - this._windowSamples) / seconds, 1);
            ulong expected = this.NewestCounter - this._windowCounter;
            long received = this.Received - this._windowReceived;
            this.LossPercent = expected > 0 ? Math.Round(Math.Max(0, (double)expected - received) * 100 / expected, 1) : null;
            this.StartWindow(now, this.NewestCounter);
        }

        private void SendStun(IReadOnlyList<IPEndPoint> servers, DateTimeOffset now)
        {
            this._stunLastSent = now;
            foreach (IPEndPoint server in servers)
            {
                byte[] request = Stun.BindingRequest(out byte[] transaction);
                this._stunPending[Convert.ToHexString(transaction)] = server;
                this.Socket.Send(request, server);
            }
        }
    }
}
