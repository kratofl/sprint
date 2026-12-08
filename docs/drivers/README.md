# Sprint for drivers

What Sprint does, page by page. To install it, see the [README](../../README.md#installing).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/overview-dark.png" />
  <img src="../../assets/screenshots/overview-light.png" alt="The Overview page: the next plan, the game and devices, and recent sessions" />
</picture>

## Plan the race

The session planner plans a daily race, the weekly race or a special event: pick the car and track,
and it picks qualifying and race targets from your recorded laps, works out the fuel for every stint
within the race's tank and virtual energy limits, and puts the targets on your wheel from the next
lap, the fuel to spare at the end of your stint among them. The fuel calculator does the sums without making a plan.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/session-plan-dark.png" />
  <img src="../../assets/screenshots/session-plan-light.png" alt="A session plan: the qualifying target from your fastest lap and the race fuel per stint" />
</picture>

## Compare your laps

Analysis opens a lap with its line on the track and every channel the car recorded. Compare it with
any other lap, your own, imported or one a friend sent as a lap file, and see where it gains and
loses, corner by corner. A wheel button set to Mark this spot leaves a note on the lap where you
pressed it, to read and rewrite here afterwards.

Arrange the charts your way: drag a channel from the list onto a chart to draw it there (two units
to a chart at most), between charts for a new one, or onto a chart's foot to group them under a
name. Sprint keeps the arrangement for every lap. Drag across a stretch of the charts to zoom into
it; a double-click shows the whole lap again.

In practice, compare runs rather than laps. A session shows each drive out of the garage with its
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

On track picks a lap to chase and draws it over the game while you drive.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/screenshots/on-track-dark.png" />
  <img src="../../assets/screenshots/on-track-light.png" alt="On track: your laps here and the one being chased" />
</picture>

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

Setups keeps the game's setups by car and track, with the setup each run drove on. Export… on a
setup saves the version you are looking at as a setup file wherever you pick, except the game's
own folder: copy it in yourself to load it.
