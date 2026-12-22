# Desktop redesign

Where the desktop app is going, page by page: Linear's grammar for the shell and the list and
detail pages, ATLAS's for telemetry, in Sprint's own look (Figtree, `desktop.css`, orange for
action). [`DESIGN.md`](DESIGN.md) describes the app as built and stays binding for code that has
not been rebuilt yet. When a page is rebuilt to this file, its rules move into `DESIGN.md` and leave
here. Progress and open questions live in the GitHub epic, not here.

## Where it applies

| Surface | Rules |
| --- | --- |
| Sessions list, Plans | This file: flat rows, a property panel, sentence filters, Display, pills. |
| An opened session and its laps | ATLAS inside the shell: charts span the full width on one lap-distance axis with one cursor, every lap of the compare set is in every chart, cards are tight. Toolbar, tabs, Display and colours follow this file. |
| Pit wall | Its own instrument in its own window (canvas black, dense timing, the tile wall). Shares only tokens and type. |
| Dash designer, wheel dash | Their own rules ([`dash-rendering.md`](../internals/dash-rendering.md), the dash palette). The designer's window chrome is built: [`DESIGN.md`](DESIGN.md#dash-designer). |

## Principles

1. **Earn attention.** Only the task is in focus; what merely orients you steps back. Chrome has no
   colour. Orange marks only where you act (one primary button per view) or progress.
2. **Structure is felt, not seen.** Spacing and soft rounded cards carry the layout, not lines.
   Before adding a line, try space or a card.
3. **One good default.** Every page ships with Sprint's layout and works without setup. Changing it
   is possible, never required, and can always be reset to Sprint's. No modes, no wizard, no empty
   page to fill.
4. **Same data, different views.** Grouping, order, columns and pages change how you look at the
   data, never the data.
5. **The keyboard reaches everything.** Every command is in Ctrl+K; frequent ones have one key.
6. **Plain words.** What a driver knows: Sessions, Laps, Setups. No jargon, codenames or "Pro".

## Shell

Built: the rail, the panel, the area sidebar and the strip are in [`DESIGN.md`](DESIGN.md#navigation).
What a page puts in its sidebar comes with its page below.

- **Drilling in takes the full width.** An opened item (a weekend, a lap) drops the sidebar; its
  toolbar starts with ‹ and the level above (‹ Sessions, ‹ Practice). Esc goes up one level. The
  panel's toolbar names what it shows (the picked car, the opened weekend), never the area again.

## Colour

Built: neutral greys, the edges, the text levels, where you are and the colours of compared laps are
in [`DESIGN.md`](DESIGN.md#color).

## Type, shape, density

Built: weights, the 4px grid, 32px rows, sticky 28px group heads, radii and pills (filter chips,
tabs, labelled toolbar buttons) are in [`DESIGN.md`](DESIGN.md#shape-and-spacing).

- Filter sentences are pills too.
- Floating layers (menus, Display, popovers, Ctrl+K) get a hairline and a soft shadow.

## Components

Built, in [`DESIGN.md`](DESIGN.md): the property panel, the toolbar's order, Filter, Display (also on
session pages), view tabs, Edit page, and the lap detail's compare set and + Lap.

- **List rows and groups.** One line: the name first, meta after, figures right-aligned.
- **+ Lap, still to come:** the car chip removable, to compare with another car at this track (the
  host lists only this car's laps here), and a suggested lap of your best sectors stitched into one.
- **Menus, Ctrl+K, dialogs.** Ctrl+K holds every command, page and session. Dialogs are solid, only
  to create or confirm.

## Keyboard

Built: [`DESIGN.md`](DESIGN.md#keyboard). Still to come: Space peeks the row (today it picks it, as
a click does).

## Menus

Built: the look and the six menus in [`DESIGN.md`](DESIGN.md#navigation). Still to come, each
waiting on the host:

- **File:** Export laps… (Ctrl+E), several laps at once; the host saves one lap at a time.
- **Session:** Rename session… and Delete session….

## Pages

### Sessions

Built: [`DESIGN.md`](DESIGN.md#sessions) (the list, an entry's page and the lap detail). Still to come:

- **Result.** The list's panel and an entry's strip give the finishing position ("P6") once it is
  recorded; today neither the host nor the plan keeps it.

### Plans

Built: [`DESIGN.md`](DESIGN.md#plans). Still to come:

- **Fuel ratio.** On a car with virtual energy, fuel is the energy times the fuel ratio (0.80: 1 %
  energy is 0.80 l), which comes from the plan's setup and is one of the plan's properties; the
  race's Fuel tile then says "energy × 0.80". The host does not know the ratio yet, so the tiles
  show its fuel figures.
- **Result.** The list's Where gives the finishing position ("P6") once the result is recorded with
  the plan.
- **Setup** is a picker of the car's setups.
