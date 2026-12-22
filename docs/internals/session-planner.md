# Session planner and the lap-history corpus

Decisions behind the planner, the lap-history corpus, plan targets, results import and setup
capture. Code: `app/Sprint.Desktop.Core/Features/SessionPlanning/` and `Features/Setup/`, wired in
`app/Sprint.Desktop.Host/Program.cs` and `TelemetryIngestionPipeline.cs`; UI in
`app/desktop/src/views/SessionPlannerView.tsx`. Epic #8.

## Boundaries

- Planner logic is game-agnostic. It consumes `TelemetryFrame` and Sprint records only, never a
  `Sprint.Games` structure. Game data enters through `IGameProvider` capabilities, which return Sprint
  records.
- The UI depends on `SessionPlannerService` (through host commands), never on a store or files.
- Remote sync, when built, is a new `ISessionPlanStore` / `ILapHistoryStore` implementation. Plans
  and targets are plain serialisable data; targets are intent, so last write wins.

## Plans

- Lifecycle `Draft → Armed → Tracking → Completed` (or `Abandoned`), moved by the game, not by the
  driver (below). Only one plan may hold the active slot (Armed/Tracking). A plan that ends by itself
  is settled by one rule (`Settle`): `Completed` when its race recorded a lap, else `Abandoned` — the
  game leaving it, and a plan left `Tracking` (a crash, or Sprint closed before the race was seen to
  end) on the next start, so the slot never wedges. The driver's Finish is always `Completed`.
- `PlanMode { Planned, Quick }` is persisted, not derived: a quick plan's inputs carry lower confidence
  and that must stay visible after creation. `Planned` is the first member so plan files written before
  modes existed keep their meaning.
- One way in: **New plan** (the list's one primary) asks the kind of race first (`PlanKind`: LMU's
  daily race, its weekly race, a special event, or custom), then the car and track as tiles, the
  length as the kind's usual lengths, the race's rules and the fuel — quick enough for a daily race.
  A plan is changed in place on its page, each property a picker that sends `plan.update`; car and
  track stay what it was made for, since its laps and targets are keyed on them. **Fuel calculator**
  (Tools menu) is the same calculator saving nothing. A daily race is a `Quick` plan; practice programs are not offered as its targets.
- Detection (`SessionPlannerController.Detect`) and the tiles (`PlanPicker`) ride on
  `GET /api/planner/context`, taken once when the dialog opens so a tile never changes mid-edit; the
  detected (else last) car and track start picked.
- The tiles offer every car and track the game has, driven or not (`GameCarCatalog`,
  `GameTrackCatalog.Offered`), not only what was recorded: planning a car not driven yet is normal.
  A driven car or layout is offered under the name its laps are filed under, never the catalog's
  spelling of it, or the plan would key a bucket its laps never join. The car catalog is hand-kept:
  its makes must be spelled as the game's model names start, since a car's name is class + make.
- The LMU schedule (racecontrol.gg) is not read: it lists only the daily races, by name, track, total
  session time and start times — no classes, race length, tank or energy rules, weekly race or
  special events ([lmu-schedule-feed.md](lmu-schedule-feed.md)).
- Name is optional; the derived name (`Track – Car`, `SessionPlannerService.DerivedName`) is shown as
  the placeholder and is exactly what a plan created with a blank name gets.
- Race length is detected only while the game is in a race: the lap count, else the total session
  time, each inside `PlanLimits`; otherwise the user is asked. A practice's 90 minutes are not the
  race's, and a garbage duration would quietly become a garbage fuel estimate. `plan.create` and
  `plan.update` refuse figures outside `PlanLimits` for the same reason, and the estimate itself
  stops at `RaceFuelEstimate.MaxLaps` / `MaxStints`, since it is rebuilt on every state poll.
- Context fields offer what Sprint has recorded (`PlanContextOptions`) but stay free text. The corpus
  is keyed on exact strings, so a typed "Spa Francorchamps" next to a recorded "Spa-Francorchamps"
  splits the data; a closed list would make planning for an undriven car impossible.
  `ILapHistoryStore.LoadContexts()` reads only the context objects so listing options does not
  materialise every lap's curve.
- The plan follows the game; there is no arm or start in the app (`SessionPlannerService.Ingest`).
  With the slot free, the newest draft for the car and track the game is at is armed (`TryPickUp`;
  a frame naming neither picks nothing, and a plan made without a car or track is never picked up).
  Armed, it opens qualifying, then the race, once the game has reported that session for a second
  (`TryAutoStart`); a tracked qualifying moves on to the race the same way, never back. An armed plan
  goes back to draft, and a tracking one ends, once the game has been at another car or track,
  or out of a tracked race in another session, for 5 s (`HasLeft`). Every hold is continuous
  (`ContinuousHold`): a gap of more than a second between frames starts it over, so a frame, a
  pause and another frame is not "for 5 s".
- LMU can go back to its menu without a frame saying so, by no longer naming the session: a tracked
  race that recorded a lap is also over when the game reports no session for 5 s. A race with no lap
  yet does not end on that — it is the grid loading. Only frames end a plan, never their absence:
  LMU sends no new frame while its shared memory is unchanged, which a pause likely causes, so a
  silence rule would finish a paused race. A race whose frames simply stop stays tracking until the
  next start settles it.
- The driver has three controls, shown only while they apply. **Not this one** on an armed plan
  (`plan.disarm`, `Decline`) puts it back to draft and keeps any draft at that car and track from
  being picked up until the game has been at another known car or track for 5 s — otherwise the next
  frame would arm it again. Held in memory only; following or making a plan lifts it; the planner's
  own letting go never sets it. **Follow this plan** (`plan.arm`, `Arm`) on a draft at the game's car
  and track while no plan is active is its inverse: it arms that plan. The app tells the game's place
  from `settings.lastSeenContext` while telemetry is live; `Arm` refuses a plan that is not a draft.
  **Finish** on a tracking plan is `plan.stop`. `plan.start` stays for tools and tests.
- A plan that ends — Finish, or the game leaving it — keeps its car and track from picking up
  another draft the same way, until the game has been elsewhere for 5 s: the game is usually still
  there, and the next frame would otherwise arm the next plan at once. The driver follows one when
  they want it. Startup recovery sets nothing: where the game is is unknown then.
- Each recorded lap carries the id of the plan active (armed or tracking) when it crossed the line
  (`LapHistoryRecord.PlanId`), and a corpus session the plan id of its newest lap that has one
  (`CorpusSession.PlanId`). Sessions groups a plan's weekend by that id, never by matching car, track
  and dates; laps recorded before it have none and stand alone. Only a plan that still exists and is
  past draft owns its sessions: a declined (back to draft) or deleted plan owns none, and its
  sessions stand alone though they keep the id. Deleting a plan never deletes a session.

## The lap-history corpus

Separate from plans: plans are a short list made on purpose, the corpus grows to hundreds of sessions.
Two writers (the live recorder, the results importer), one reader. One JSON file per session under
`lap-history/` in the desktop data folder, so a corrupt file costs one session.

- **Context key is `game` + `trackCourse` + `carModel`.** Track length is stored beside it as a
  cross-check; car class is metadata so a "same class" fallback stays possible, and so is the tank
  (`fuelCapacityLiters`, recorder only — imports never know it). Both writers must map
  onto exactly these fields or one real context splits into two buckets that never join. A test runs a
  live frame through the LMU mapper and recorder, imports XML into the same store, and resolves
  statistics over both — keep it passing.
- **`carModel` is the car's name, not the game's**: class + make ("Hypercar BMW", "LMGT3 Porsche",
  "LMGTE Ferrari"), and for LMP2 — every car an Oreca 07 — the championship ("LMP2 ELMS", "LMP2 WEC").
  One rule, `CarNames`; the recorder, the importer and the plan prefill all go through it. LMU names a
  livery live (`mVehicleName`, "DKR Engineering #3:ELMS26") and a model in its archive (`CarType`), so
  neither can be the key: a friend's lap in another livery of the same car must match. Live, the name
  comes from the telemetry block's `mVehicleModel`/`mVehicleClass`/`mVehicleChampionship` (the garage
  screen has no telemetry block and borrows them from the last cockpit frame of the same livery);
  imports from the archive's `CarType`/`CarClass`/`Category`. The model (`carType`) and the livery are
  kept beside the key as detail. A car the rule cannot name keeps the game's name.
- History filed before that rule is renamed once, at host start (`StoredCarNames`): a stored livery is
  looked up in the results archive (every entrant's `VehName` → `CarType`/`Category`, ~3 s to parse,
  only when a livery needs it), LMP2 is named by its class (`LMP2_ELMS` → ELMS, `LMP2` → WEC), an
  imported session's stored model is named directly. A context that states `carType` or `livery` is
  never looked at again, matched or not. A shared lap from an older Sprint is named the same way on
  import; plans saved before keep the livery they were made with.
- `HistorySessionKind` is an on-disk enum, deliberately not the telemetry contract's `SessionType`, so
  a contract rename cannot change how stored history deserialises.
- **The recorder is always on**: every session type, practice included, plan or no plan. Not recording
  is unrecoverable; filtering later is cheap. Persistence goes through a dispatcher so a slow disk
  never stalls the telemetry read, and a store failure is logged, not propagated.
- Every qualifier (conditions, fuel, energy, tyres, program tags) is nullable. Imports can never supply
  them, so filtering on them would discard imported laps. Usage is measured between crossings: the
  first lap of each session has none and a refuel yields `null`, never a negative.
- **A session that starts over is a new one**, though kind, track and car stay the same: with Sprint
  open all day the game counts laps from 1 again, and filed on into the open session they were
  dropped as already seen (until 2026-12-22; the archive import then offered them). The recorder
  closes when the session clock (`SessionWatch`) or the lap count in the car runs back. The garage
  screen reports no lap, so a count seen there ends nothing.
- **A crossing waits for its lap time.** LMU's lap number (telemetry) and lap time (scoring, ~5 Hz)
  can tick over a frame apart at the line, either way round, so the crossing frame can still carry the
  lap before's time. The recorder files a lap only once a new time arrives within a second of the
  line, and drops a crossing that gets none (an out lap). Filing on the crossing frame gives every lap
  its predecessor's time.
- Virtual energy is recorded beside fuel: an LMU hypercar stint is energy-limited as much as
  fuel-limited.
- The recorder, the importer and the planner share one store instance (host composition), so a
  recorded lap is visible on the next state poll. That instance is a `CachingLapHistoryStore`: it
  drops its cache on write, so every writer must go through it — a second store would let the corpus
  change behind it.
- The corpus never goes into `/api/state`. At 470 sessions it was 2.5 MB of a 3.1 MB poll and made
  each poll take ~200 ms. The state carries what views show (`sessionCount`, each session's
  totals in `analysis.sessions`), built on the host; anything that needs laps gets its own endpoint.

### Reference curve and channel trace

- `LapReferenceCurve` is position→time at 0.5 % of a lap (201 points, ~3.2 KB). Only times are stored;
  position is `i * PositionStep`, serialised per instance. Its on-disk shape must not change — every
  target, thumbnail and delta depends on it. A test caps it at 4 KB/lap.
- A partial lap gets no curve rather than a misleading one: ≥ 8 samples, first ≤ 0.2, last ≥ 0.8, and
  no interior gap over 5 % of the lap. Invalid laps still get curves; validity is a selection rule.
- `LapChannelTrace` is a second, detailed tier (named channels on a ~2 m grid) stored apart from the
  session JSON — see [live-compare.md](live-compare.md).
- Tier is a property of the lap, not the session: `full trace` / `reference curve` / `time only`.
  Imported laps have no curve and degrade honestly to scalar targets.

## Statistics and targets

- A target is picked from three figures, never a list of hundreds (the list of every lap stays behind
  them): **Clean pace**, the median of the clean laps — no more than 7 % slower than the fastest
  (`PlanTargetResolver.CleanPaceMargin`), so pit, traffic and accident laps cannot drag it; the median
  over every lap could, after a safety car or a stop each stint; **Best 5 average**, the clean lap
  nearest the average of the five fastest; and **Fastest**. A race lists the clean pace first,
  qualifying the fastest. The dialog says only what each is, the lap and the time.
- Every preset resolves to a real, driven lap (the lower median on even counts). A synthetic time has
  no per-corner pace and so no curve.
- Targets are stored per `SegmentKind` on the plan, not on `PlanSegment` (which holds actuals and does
  not exist at planning time). A target is (scope, statistic): scopes `Current Quali` (labelled with its
  session timestamp — no silent recency cutoff), `Quali`, `Practice`, `Practice program`; statistics
  `Fastest`, `CleanPace`, `BestFiveAverage`, `Specific` (`Median` and `Slowest` only on targets
  stored before; they still read).
- `plan.setTarget` names the pick (scope, statistic, or a lap) and the host resolves it against the
  corpus again, so only a lap that was driven can be stored.
- A qualifying target is offered only from laps with their line (`PlanTargetResolver.Choices` with a
  kind; `plan.setTarget` resolves the same way): it drives the delta along the lap, and a lap with
  only its time (an import) left the wheel's delta on "NO TARGET" until a session best existed. The
  race keeps every lap.
- `Specific` opens a scrollable list of every lap, never a dropdown. There is no typed lap-time entry:
  a lap time is something a car did. Stored `Manual` targets still deserialise.

## Race fuel

`RaceFuelEstimate` (#50) is built on the host for every plan and sent as `state.planFuel` by plan id;
the Race card only renders it. Small, and cheap over the cached corpus, so it follows new laps and
setting changes on the next poll.

- Lap time and fuel per lap are the **medians** of the context's valid laps (`FuelHistoryFigures`),
  each with its sample size. `FuelHistorySource` chooses every valid lap or only race laps.
- One rule per figure, for stored plans and the dialogs alike: a value the driver **typed** wins;
  history fills in where nothing was typed. Imports carry times but never fuel, so one figure can come
  from each.
- The plan dialogs keep typed lap time and fuel per lap (a car not driven yet, a number known by
  heart) but pre-fill them from the history of their car and track, asked again when either changes,
  say "From your N laps" under the field, and never overwrite what the driver typed
  (`FigureField`). A field left at its pre-fill is saved as null (`savedFigure`), not as the number it
  showed, so the plan keeps following new laps; only a typed value is stored and pins the figure.
  Emptied or 0 is no typed value: the field is back on the laps (their median and note), so a form
  never looks empty while the plan uses the median. The history follows the dialog's car and track:
  the calculator answers it even when it refuses a figure, and a failed answer drops another car's.
- The dialogs' calculator is `POST /api/planner/fuel-estimate` (`RaceFuelEstimate.ForInputs`), asked
  as its inputs change; the renderer never works a figure out. It sends what the plan would save, so
  it shows what the Race card will. Inputs are held to `PlanLimits` and a refused one answers with the
  reason. The live car's tank stands in only when the inputs name the car and track the game reports.
- A timed race is its minutes over the lap time, the running lap driven out (ceiling). No lap time,
  no lap count — never a guess.
- Litres per stint need the tank, the largest the recorder saw on the car, else the tank of the car in
  the game, for the active plan only (another plan's car may hold a different tank). A race's tank
  limit (`TankLimitLiters`, "70 L tank") holds that tank down, and stands in for it while it is
  unknown. Without any the card says so rather than inventing one. The reserve rides in the last stint.
- A stint also ends where the virtual energy runs out: the median energy a lap used (the game's 0–1
  share) against the share the race allows (`VirtualEnergyPercent`, else all of it). Whichever ends
  first cuts the stints, and the card says when it is the energy. A car without energy laps is cut on
  fuel only.
- Not modelled yet: the server's fuel multiplier — laps from a ×2 session count as they were driven.
- The race segment always records the format the game reports (`DetectedRaceFormat`), shown on the
  card; the mismatch warning on top of it honours `WarnOnRaceFormatMismatch`.

## Target delivery to the wheel

`PlanTargetDelivery` splits by what each target physically needs:

- The chosen lap's curve becomes the `DeltaTracker` plan reference, so `lap.delta` / `lap.target`
  measure against that lap. No telemetry contract change: a position-relative delta can only be
  computed inside the tracker. The plan curve is held apart from the session best, so clearing the
  target restores the comparison underneath.
- Scalars (lap time, planned fuel per lap) arrive as `DashTargets` on `DashBindingContext`, exposed as
  `target.*` bindings. Putting them on `TelemetryFrame` would make every adapter and `packages/types`
  carry fields describing a plan, not a car.
- **Everything latches at the start/finish line.** `PlanTargetDelivery.Observe` applies a pending target
  at the lap increment (or immediately when there is no lap to protect). A target that flips mid-lap
  would measure a lap against something it was never driven with. It fires on every boundary so a
  tracker that dropped state recovers one lap later. The UI says "Applies from the next lap".
- Scalar-only targets never fake a delta: a curve-less lap leaves the tracker on its own session best.
- A plan that leaves its fuel per lap to the laps gets the median the state poll last worked out
  (`IFuelHistorySource.Cached`). The latch runs on the telemetry loop, which must never read the
  corpus or wait on its store's lock, so a figure no poll has worked out yet is no target until the
  line after one has.
- The target lap's reference curve follows the same rule: the state poll finds it
  (`PlanTargetDelivery.ResolveReferences`) and the latch only reads what was found, so until a poll has
  found it the tracker stays on its own session best.
- **Absent is not zero.** Unset `DashTargets` members resolve to absent and widgets show no-data.
- **Two fuel targets, both signed, never the burn itself** — a target that follows the burn can never
  be missed. Both measure against `target.fuelPerLapLiters` (the engineer's, the plan's, or without a
  plan your usual fuel per lap for that car and track, like the delta's fastest lap).
  `fuel_target` (Lap Fuel Target) is the last lap against it, in a race as anywhere ("+0.74 L/lap").
  `stint_fuel_target` (Stint Fuel Target) is `target.stintFuelSpareLiters`: the fuel in the tank less
  that figure for every lap left in the planned stint, the one just started included ("+1.2 L").
  Only in a race on a plan with stints, and not past the plan's last lap. It latches at the line with
  the rest, from the stints the state poll worked out (`ResolveReferences`), laid over the race's laps
  like the pit wall's stint tile (`RaceFuelEstimate.StintEndLap`, `planStints` in `pitwall/fuel.ts`):
  the two must agree. Neither is the litres to spare at the flag over the stops LMU's strategy plans,
  a full tank each, as `fuel_target` once was: a race reporting dozens of stops showed thousands of
  litres (2026-12-06).
- **The usual burn weighs today with history.** `car.fuelPerLapEstimateLiters` is the session's
  clean laps weighed with the lap-history median for the car and track, which counts as up to five
  laps (`LapUsageTracker`); the refuel and the fuel target read it.

## Results import

- XML is an import path, never a query path. No game-native type escapes the importer.
- The importer keys on `TrackCourse` (the layout, never `TrackVenue`) and `CarType` (the model).
  `LeMansUltimateGameData.GameName` is the single constant both writers stamp. A file that cannot be
  keyed is skipped and logged rather than filed where the recorder can never join it.
- **Online, `isPlayer=1` marks every human, not the local driver**, and nothing else in the file says
  whose machine wrote it. The importer takes the local driver's names from the files with one human
  in them and looks for those; a file without one is skipped, never guessed. Imports before
  2026-12-22 took the first human, so `ForeignImportCleanup` moves the sessions a result file proves
  another driver's to `backups/foreign-imports/`, once at host start, and imports the driver's own
  from the same files. Cloud sync is off so far; a pull would bring back such a session if it was
  pushed before.
- **Idempotency is the id**: `imported-{game}-{course}-{kind}-{timestamp}-{player}`, slugged. No hashing.
  A moved results folder costs one re-parse and zero duplicates.
- `ResultsImportLedger` records path + size + last-write for imported **and** declined entries, so a
  launch with nothing new opens no files. An entry nothing can be read from is settled as declined. Declined is separate from imported; manual entry points scan
  with `includeDeclined: true`.
- The startup prompt shows a per-kind breakdown and writes nothing until answered — silent import
  would put hundreds of untraceable sessions behind every figure. Every outcome resolves inside the
  dialog, never as a toast. Import entry points are absent for a game whose provider has no `Results`.
- What the archive never states (fuel, energy, conditions, setup, curve) stays null. Untimed laps are
  dropped rather than written as zero.

## Setups

- An `.svm` value is `<index>//<readable value>` (`CamberSetting=30//-1.0 deg`), stored verbatim. The
  readable part is only there for the saved index, so a step Sprint changes a value to reads as some
  setup for the car named it (`SetupLibrary.KnownSteps`), else relative to the nearest named step
  ("P2 + 1", `SetupsDomain.stepName`), and that is what Sprint writes after the `//`. Such names are
  never learnt back as steps.
- The readable part is in the game's UI language when it saved (`deg`/`Grad`, `N/A`/`N/V`), so two
  setups are compared by index, not by text.
- `SetupLibrary` looks at the folder on each request and when `SetupWatcher` sees it change, reads
  only files whose timestamp moved, and keeps every new content as a version. Capture dedupes by
  content digest. A file gone from the folder leaves the list; its versions stay in the store.
- Which setup was driven is never recorded as a guess: shared memory does not say (it does name the
  tyre compounds, which every lap records), so the driver puts a setup on a **run** in Analysis.
  Until they do, Analysis *shows* a guess beside the run (`SetupLibrary.TryGuess`: the version saved
  last before the run for this car at this circuit), drawn as one; it never reaches
  `run-setups.json` or the Setups pages' figures. The game's local web API (`localhost:6397`) would
  say, but it is not a published interface, so Sprint does not use it.
- A setup changed in the garage and not saved leaves no file behind. What the car reports out of the
  garage (ARB, brake bias, TC, ABS, maps: the trace's setting channels at the start of the run,
  `CorpusRun.StartSettings`) is the only record of it; the Runs card shows those as "From the car",
  and where both runs report a setting the car's value speaks for the file's row
  (`AnalysisRunSteps.ts`), so a garage change saved later is not told twice.
- A run is an outing (`LapHistoryRecord.Outing`): the recorder starts a new one each time the car
  leaves the garage, the only place a setup can change. In the garage means out of the car (the
  game's garage screen) or standing still in its stall (`CarState.InGarage`); rolling through the
  pit lane past the stall is not. Laps without an outing (imports, older recordings) are one run.
- Picks live in `run-setups.json` (`RunSetups`), not in the session files: the recorder rewrites
  the session it is filling from its own copy on every lap, which would drop a pick made while
  that session is still being driven.
- A pick keeps the version the file held when the run started (`SetupLibrary.VersionAt`). Leaving
  the garage makes the library look at the folder, so that version is kept even if the game
  overwrites the file before anyone opens Setups.
- `LapHistorySession.SetupReference` (null / `"unknown"` / a snapshot id) and
  `SetupAssociationService.Propose` predate runs and are not wired.
- Sprint writes into the game's setup folder, and only there: Save (`setups.save`, only the changed
  lines, `LmuSetupFile.Apply`), New variant (a copy under the source's name plus the variant) and
  Import. Each write goes in through a temporary file renamed over the target
  (`LmuSetupRepository.Write`) and is kept at once as a version marked `BySprint`. Save carries the
  version the changes were made on and is refused when the game saved the file since, so a garage
  save is never overwritten unseen.
- Import is two steps: Electron hands the host the dropped or picked paths (`/api/setups/import-review`),
  the host reads them (loose `.svm` or the `.svm` entries of a zip; `SetupImportFiles`) and holds that
  one review in memory, and `setups.import` writes the files given a track. A file named as one already
  at that track replaces it; the old content stays a version.
- Delete is not a command: the host names the file and remembers it (`/api/setups/recycle`,
  `SetupLibrary.ForRecycling`), Electron moves it to the recycle bin (`shell.trashItem`). Undo
  (`setups.restore`) writes the last version's original back from Sprint's store, not from the bin,
  so it works after the bin was emptied and only while the host runs.
- Export (#190) saves a version's original file byte for byte (`SetupSnapshot.Original`, kept beside
  the values and outside the content id) where the driver picks. The host turns away a destination
  inside the install in use, a Steam install or the setups folder (`SetupExportDestination`) before
  Electron writes. A write follows links, so both sides are compared with links resolved and the
  file goes in by renaming a temporary one over it (`electron/exportFile.ts`). Versions captured before files were kept have none and cannot be exported; a
  file still holding such a version fills it in on the next look.

## Settings

`AppSettings.SessionPlanner` holds planner defaults: the reserve new plans start with, which laps the
fuel estimate draws on, and the race-format warning. They sit behind the gear in the plan list's
header, each change a validated `planner.settings` command — features own their defaults; the global
Settings page holds app-level preferences only (trace expiry lives there, beside storage). Defaults
seed new plans and never lock them: `plan.create` without a reserve takes the default. Enums persist
by name (`JsonStringEnumConverter`) so reordering members cannot change stored meaning. Online
detection (#102) has no setting until it is built; an older file's `autoDetect` key is kept as
unknown data.

## Deliberately open

- Practice programs (`PACE`, `QUALI`) — only the corpus tags are settled. Which practice laps a plan's
  targets draw on is settled per kind: every practice lap with the car at the track for a daily or
  weekly race; for a special event or a custom race a choice between those and only the practice the
  plan itself recorded (with programs as the preparation), not built yet.
- Setup variant lineage — parent links, diff presentation, naming.
- Online detection (#102), stint-lap targets.
- Declarative dash condition rules (#159) and a `lap_summary` alert.
- LMU weekly schedule feed — see [lmu-schedule-feed.md](lmu-schedule-feed.md).
