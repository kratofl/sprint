# Sprint for drivers

What Sprint does, page by page. To install it, see the [README](../../README.md#installing).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/overview-dark.png" />
  <img src="../../assets/screenshots/overview-light.png" alt="The Overview page: what each tool holds now, your figures for the last 30 days and charts of your driving" />
</picture>

## See how you drive

Overview is the first page. Its top row says what each tool holds now (the session running, the lap
you drive against, the next plan) and opens it. Under it, for the time you pick: your time on track,
laps, personal bests and clean laps, how your weeks went, your best lap at the track you drive most
against your fastest friend, where you drive and your bests against your friends'. Each figure and
chart has ⋯ to change or remove it; Edit page adds or moves them, and Reset to Sprint's layout
brings back the default.

## Plan the race

Plans is where you plan a daily race, the weekly race or a special event: pick the car and track,
and it picks qualifying and race targets from your recorded laps, works out the fuel for every stint
within the race's tank and virtual energy limits, and puts the targets on your wheel from the next
lap, the fuel to spare at the end of your stint among them. You never start a plan: when you drive
its car at its track, it follows the game through practice, qualifying and the race, and finishes
when the race does. If it picked the wrong plan, Not this one puts it back until you have driven
somewhere else, and Follow this plan on the one you want picks it instead; after a plan ends, the
next one at the same car and track waits for Follow this plan too. Finish ends a plan yourself. Change its length, rules or targets right on the plan's page. The fuel
calculator (Tools menu) does the sums without making a plan.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/session-plan-dark.png" />
  <img src="../../assets/screenshots/session-plan-light.png" alt="A session plan: the qualifying target from your fastest lap and the race fuel per stint" />
</picture>

## Compare your laps

Sessions lists each car's sessions by track. A plan's practice, qualifying and race open together
as one weekend; its page puts every lap on one pace chart, a card per session under it. Click a dot
to open that lap, or Shift+click it to add it to the laps you compare. The session you are driving
is at the top and fills as you go.

A lap opens with its line on the track and every channel the car recorded, against your best here.
Up to four more laps join it with + Lap (Ctrl+L): your own, imported or one a friend sent as a lap
file. Drop a lap file anywhere on the window to import it; a telemetry CSV from Bealien works too,
once you say which car it was. Every chart draws them all, and Where the
time goes says which corners it gains and loses.
[ and ] step to the lap before or after. A wheel button set to Mark this spot leaves a note on the
lap where you pressed it, to read and rewrite here afterwards.

The lap has pages, Summary, Driving, Tyres, Brakes and Energy (1 to 9 switch them; + adds your own).
Edit page arranges one: drag a channel from the list onto a chart to draw it there (two units to a
chart at most), between charts for a new one, or onto a chart's foot to group them under a name.
Reset page brings back Sprint's. Sprint keeps your pages for every lap. Drag across a stretch of the
charts to zoom into it; a double-click shows the whole lap again.

In practice, compare runs rather than laps. A session's card shows each drive out of the garage with its
pace, how evenly you drove it, how much it dropped off and what it used, over the laps that count
(no out-laps, in-laps or spins). Compare runs puts runs side by side, from any of your sessions with
the car there, with what changed between their setups.

Each run also says what changed since the run before and what it gained or lost. A newer save of
your setup lists what the save changed. A change made in the garage and not saved shows as "From the
car": what the car reported leaving the garage (ARB, brake bias, TC, ABS, maps). Until you put a
setup on a run, Sprint guesses the one you saved last for this car there and marks it as a guess;
pick the right one to correct it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/analysis-dark.png" />
  <img src="../../assets/screenshots/analysis-light.png" alt="A race lap compared with the fastest qualifying lap: time gained, speed, pedals and the line on the track" />
</picture>

To train against a lap, yours or a friend's, open it and pick Session › Drive against this lap.
Tools › HUD while driving then draws it over the game while you drive; Arrange HUD places its
windows on your monitor.

## Your dash, on your wheel

Build wheel dashes from a widget catalog; the editor, the on-screen preview and the wheel show the
same picture. Add wheels and screens, set rotation, offsets and what each one shows: a dash, a flag
display, a lap timer or a rear-view mirror of a desktop region. A browser display shows a dash in
any browser or VR overlay tool on the same PC.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/dashes-dark.png" />
  <img src="../../assets/screenshots/dashes-light.png" alt="The Dashes page: dashes filed by category, each shown as it draws on the wheel" />
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/device-dark.png" />
  <img src="../../assets/screenshots/device-light.png" alt="A wheel’s settings: frame rate, orientation and alignment of its screen" />
</picture>

### Setting up a USB screen

Sprint supports the **VoCore M-PRO** and **USBD480 NX** over WinUSB, so the screen needs the WinUSB
driver bound. A screen already working with SimHub works as-is; otherwise bind it with SimHub's
screen setup, the screen maker's driver setup or [Zadig](https://zadig.akeo.ie).

## A race engineer on the pit wall

Link two PCs directly, no server needed, and your engineer gets a pit wall: timing, the track,
flags and race control, fuel and stint plan, the car and live telemetry traces, arranged as they
like across one or more screens, and ready to arrange before you ever link. It works like a browser:
pages are tabs (drag one off to give it its own window), Add tiles in a tab’s ⋯ menu adds tiles, tiles move and resize
by their handle and corner, and every change saves at once (Ctrl+Z undoes it). Box now, a new
target lap, a fuel target to save down to or any short message goes straight to your wheel, and
the engineer sees when you've read it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/pit-wall-dark.png" />
  <img src="../../assets/screenshots/pit-wall-light.png" alt="The pit wall: timing, the track with a yellow sector, the radio to the wheel, target lap, fuel and stint plan" />
</picture>

## Setups

Setups shows the game's setups by car, Race then Quali, a row per track with its variants (Dry or
Wet, Esport or Safe). It stays in step with the game's setup folder: change a value on a setup's
page and "Save to the game" writes it there, ready to load in the garage, and every save keeps a
version you can look back at. Drop `.svm` files or a setup shop's zip anywhere on Sprint's window to
add them; + after a track's variants copies a setup as another variant. Delete puts the file in the
recycle bin, with Undo at the foot of the page. Export… saves a setup as a file wherever you pick.
