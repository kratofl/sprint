# Live link: driver to engineer, no server

The desktop streams the driver's telemetry straight to an engineer's desktop. Two people trade a
pasted invite and reply, then the two PCs talk UDP directly. Code: `app/Sprint.Desktop.Core/Features/Peer/`.
The server path ([live-telemetry.md](live-telemetry.md)) is separate and untouched.

## Why our own protocol and no WebRTC library

- SIPSorcery, the .NET WebRTC stack, adds a geographic use restriction to its BSD licence (since
  2025). Shipping it would put that restriction on Sprint. It also had a run of remotely reachable
  parser bugs in exactly the parts a data channel uses (SCTP, ICE).
- Chromium's WebRTC in Electron would work, but the connection would then live outside the host,
  which owns the data, and it would need a second fast pipe between host and renderer.
- Telemetry where only the newest sample matters does not need SCTP's reliability. Plain UDP, one
  STUN request, hole punching and AES-GCM from the .NET standard library cover it in a few hundred lines.

## Traps

- **STUN must go out on the link's own socket.** The answer is the router's mapping for that socket.
  A second socket gets a different public port and the code would point nowhere. STUN answers and
  link packets share the socket and are told apart by their first byte.
- **Mappings expire while a code waits.** Routers drop idle UDP mappings after as little as 30 s, so
  STUN is asked again every 15 s until the other code is pasted.
- **Two STUN servers on purpose.** If they report different public ports, the router maps per
  destination (`Strict`), and a direct link mostly fails. The page warns before the user tries.
- **Windows reports ICMP "port unreachable" as a receive error** (`ConnectionReset`) on the next
  read. Probing stale candidates provokes it all the time. The socket turns it off with
  `SIO_UDP_CONNRESET`, and the receive loop also skips it.
- **The codes are the credential.** Each carries an ephemeral P-256 public key, so the packets can
  only be opened by the two PCs that made the codes. Someone who can change both codes in transit
  can sit in the middle. They are trusted because the two people trade them over a chat they trust.
- **Only packets newer than the newest are opened.** That is the replay protection, and loss is
  computed from the counter gaps. Do not add reordering: a late sample is worth nothing.
- **One sample per datagram, under 1200 bytes**, so nothing is fragmented (a lost fragment loses the
  whole sample). `PeerProtocolTests` holds the size down if `LiveSample` grows.
- **The round trip leaves out Sprint's own waiting.** Datagrams are stamped on arrival, and a pong
  carries how long its ping waited, so the page shows network time.
- **Samples go out as they are taken, up to 33 a second.** The worker steps when a sample is taken
  or a packet arrives, not only on its 50 ms timeout: a 20 Hz timer would bunch samples in pairs and
  the engineer's 30 fps traces would stutter. The host's telemetry loop runs at 30 Hz, so that is
  the real rate. The server uplink stays at 20 a second, which its ingest limit is sized for.
- **There is no relay.** When neither side can be reached (both routers `Strict`, or UDP blocked),
  the link fails after 30 s by design. A relay is server work, which is the other path.
- **Windows asks for firewall access** the first time the host opens the UDP socket. Denying it
  usually still works, because replies to our own outgoing packets pass, but it is the first thing
  to check when a link never connects.

## The pit wall over the link

The engineer's pit wall (`Features/PitWall/`) gets more than samples: a board (session, field, car)
twice a second, the moves (every car's place, our tyres) with every frame, radar ten times a second,
and the shared plan and its target lap.

- **The map moves at 30 fps, not at LMU's scoring rate.** LMU scores the field five times a second;
  the driver's desktop carries each other car on from its last score at the speed it made between
  the last two (`PitWallMover`), our own car comes from its telemetry. The engineer lays the newest
  moves over the board in the renderer (`withMoves`), polled from `/api/pitwall/moves`, because the
  whole state is polled only four times a second. Sending the whole board that often would cost the
  driver's upload about a megabit while racing online. A driver build without moves leaves the wall at
  the board's rate; no level is needed, as an older engineer drops the unknown blob kind.

- **Anything bigger than a datagram is a blob** (`PeerBlobs`): deflated, base64url (JSON escapes
  nothing in it), cut into numbered parts of one `version`. Base64 with `+` and `/` would be escaped
  to six bytes each by System.Text.Json and break the 1200-byte budget.
- **The replay rule drops a part that arrives behind a newer packet**, and a lost part loses the
  version. So the plan and target are repeated (5 s, 10 s) under the same version until they change,
  and the receiver keeps the parts it has; a board is not repeated, the next one replaces it.
- **A newer version drops the one being collected.** Versions are the sender's clock in ms (or one
  more), so they keep rising across a restart of the driver's desktop.
- **Every ping says what its build's link carries**: `PeerLinkRules.Level`, not the version string,
  which dev builds share. Raise the level when one side starts needing something an older peer does
  not send; a ping without one is level 1. Both sides then say who should update, and the pit wall
  says why it stays empty. The codes keep their own version byte, for changes that break the
  exchange itself.
- **Unknown message types read as null.** That is how an older build ignores `blob` and `radar`; keep
  `PeerMessage.Deserialize` that way when adding types.
- **The plan travels as `state.plans` writes it**, with its `state.planFuel` entry as `raceFuel`, and
  the engineer passes the JSON through unparsed, so the pit wall reads the same shape the planner
  does, whatever build the driver runs. The stint tile cuts the race from `raceFuel`, never from the
  plan's own figures: the engineer has neither the driver's lap history nor their tank. A plan with no
  `raceFuel` key comes from a driver build before it (the tile says so); a plan swapped in mid-read
  goes out with `raceFuel: null`, so keep the key present whenever the plan is shared.
- **Race control, stopped cars and the pit loss are the engineer's own work**
  (`PitWallAccumulator`), from the changes between boards on the game's clock (`Elapsed`): the game
  says none of them. So an engineer who links mid-race sees only what changed since, a stop counts
  only when it was seen from its pit entry, and a full course yellow and a safety car stay one phase
  because LMU reports them as one. LMU's `mSectorFlag` runs sector 1, 2, 3, unlike `mSector`
  (sector 3 first): its header is unsure, and a car stood in sector 1 lit index 0.
  Until a stop is measured, the pit loss is the track's typical one for our class
  (`GamePitLossCatalog`), looked up by the board's `game`: a driver build before that field sends
  none, so its engineer gets no typical figure.

## The radio to the driver's wheel

The one thing that goes the other way: the engineer's calls, target laps and fuel targets
(`PeerRadio.cs`).

- **A message is sent again until the driver's PC says how it ended** (`RadioOutbox`), every 500 ms,
  and every copy is answered with where it stands: on the wheel, seen, or left unanswered. A lost
  answer costs one resend, and an engineer who sent during an interruption gets it through when the
  link is back, within two minutes.
- **On the wheel it covers the dash** (renderer `DashRadioBanner`, set through `sd_set_radio`) for
  15 s or until a wheel button is pressed. That press is taken for the message, not run as the
  button's function; the game still gets it. Ack runs as itself (it acknowledges the message too),
  and Mark this spot drops its marker and leaves the message up, so a flagged spot is never lost to
  a banner (`RadioRules.TakesPress`). Encoders do not count. Browser displays and the HUD do not
  show it.
- **Targets are numbers, not laps, and replace the plan's at the next line.** A target lap replaces
  `target.lapTime`; the delta's reference curve stays the plan's lap or the driver's fastest. A fuel
  target is litres a lap, the figure the plan's fuel per lap is, and replaces
  `target.fuelPerLapLiters`: the two fuel target widgets and the lap review's fuel line. The newest of each kind counts, apart from the other, newest by
  message id: a lost message is sent again and can arrive after a later one. Nothing
  clears one but the link ending, and a session change keeps them, as the link does.
- **The driver's PC checks what arrives like the engineer's checks what is sent**: one line, at most
  48 characters, a target lap between 20 s and an hour, a fuel target between 0.1 and 100 L. The
  peer runs code we do not control.
- Level 5 carries the radio, level 6 its fuel target (`targetFuelPerLap`, which a level-5 driver
  would show as text but never put on the dash, so the engineer's side refuses it). The pit wall's
  Radio tile says so when the driver's Sprint is older: in place of the radio, or for the fuel
  target when it is sent.
