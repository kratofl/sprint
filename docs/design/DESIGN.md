# Sprint Design System

The authority for app UI. MUST = mandatory, NEVER = forbidden, SHOULD = default unless a documented
reason exists. The rendered wheel dash is not app UI; its rules are in
[`../internals/dash-rendering.md`](../internals/dash-rendering.md).

The desktop app wears the **pro look**: Apple's pro apps (Final Cut Pro, Logic, Xcode) as the rules —
the HIG's hierarchy, inspectors, toolbars and native Mac behaviour — with a Linear-style density and a
workbench layout (rail, panel, status bar). Dense and flat, no decoration; every control has a
light fill and a hairline, and colour marks state, not chrome. Measure a desktop change against it.

The desktop is being redesigned page by page; [`redesign.md`](redesign.md) says where each page is
going. This file stays binding for what is built until a page's rules move here.

Token values live in `packages/tokens/` (`desktop.css`, `web.css`); this file holds the
rules for using them. The web app's system is described in [Web app](#web-app); [Web token
roles](#web-token-roles) says what each web token is for.

## Reference mockups

The brand look (the web app, and the desktop on every OS) has no app mockup: [Web app](#web-app)
and its components in `web/components/` are the reference. [`mockups/`](mockups/) keeps the web
app's sheets (`web-light.html`, `web-dark.html`, `web-sheet.html`) and `components-web.html`.

## Surfaces

| Surface | Look | Tokens | Type |
| --- | --- | --- | --- |
| Desktop app on every OS (`app/desktop`, Electron) | The Sprint brand look on a tool's shell: on the window's colour a 32px menu strip across the top (the Sprint mark over the rail, the six menus; Windows' caption buttons at its right end, macOS's traffic lights at its left, in the mark's place), a 56px rail of page icons down the left and a 24px status bar; inside them one rounded panel with a hairline, its 40px toolbar carrying the page's name and actions over the page (cards are rounded boxes one step lighter than the panel). Glass menus, palette and notifications, solid dialogs. 24px controls with 12px text, a light fill, a hairline and 6px corners; 10px cards, 14px dialogs. | `@sprint/tokens/desktop.css` | Bundled Figtree, 13px/20px base |
| Web app (`web/`) | Calm web app: cards one step off the canvas, defined by a hairline edge rather than fill or shadow, small controls, frosted glass only on the shell chrome and small floating layers, solid sheets. Dense desktop scale from 1024px, touch-sized pills below. See [Web app](#web-app). | `@sprint/tokens/web.css` | Bundled Figtree on every platform |
| Wheel dash (`packages/dashboard`) | Hardware instrument with its own color domain. Not restyled with the app. | Dash palette in `packages/dashboard` | Saira Semi Condensed numerics, Inter labels |

- The web app and the desktop share one brand look: the same neutrals (`desktop.css` copies them
  from `web.css`), Figtree and flat fills. The desktop's shell is a tool's (rail, panel, status
  bar); the web keeps its sidebar and hairline-edged cards. NEVER use Material
  Design patterns (FABs with elevation, ripple, underlined text fields with floating labels, app
  bars with shadows).
- The desktop looks the same on every OS. A Mac changes only the shortcuts (⌘ in place of Ctrl;
  ⌘H stays the system's Hide) and leaves each title bar a left inset for the traffic lights; NEVER
  style anything else by platform.
- Every surface ships **light and dark**, following the OS (`prefers-color-scheme`, or
  `data-theme` on `<html>`).
- Desktop shell and shared primitives (`.button`, `.card`, `.infobar`, `.list-row`, `PageHeader`,
  `ContentDialog`, …) live in `app/desktop/src/styles.css` and `app/desktop/src/shell/`. Views use
  them instead of restyling their own.

## Visual foundations

### Flat first, glass on chrome

- The chrome is quiet and colourless: neutral greys carry the strip, rail and status bar; colour is
  for state only (the one primary action, progress, status). On the desktop the toolbar is
  `surface`, one plane with the page, with no line under it; a list page's tool row runs into the
  page the same way.
- Structure is felt, not seen: spacing and rounded cards carry the layout, not lines. Before adding
  a line, try space or a card.
- Content is flat: cards, lists, tables, inputs, the rail — no shadow, no
  gradients. Depth is for controls only, as emphasis: a hard 1px edge straight down
  (`--control-edge`, `--primary-edge`), never a blur and no movement, under buttons and the picked
  segment (flattening while pressed); a segmented trough and a field are milled in by the same edge
  inside. The current area and row are a flat fill.
- What only orients you recedes: the rail's icons are dimmed until their page is current, and
  the shell's hairlines (`--layer-stroke`) are softer than a card's. In the desktop's main window the page is the one `surface` panel on the `window`
  chrome, which is darker, so the eye lands on the panel. A card in it is a rounded box
  (`--radius-card`) one step lighter than the panel (`--control-fill`) with its `--card-stroke`
  hairline all round; dialogs and flyouts keep their own fill.
- **Glass only on:** context menus, the toolbar, alerts/notifications, toasts, popovers and dialogs.
  The desktop puts it on menus, the palette and notifications (dialogs are solid). The web's glass
  and elevation rules are under [Web app](#web-app).
- **Light-trails backdrop:** the web app sits on the light-trails artwork
  (`web/components/Backdrop.tsx`, its desktop copy `app/desktop/src/shell/Backdrop.tsx`): vivid
  behind the web sign-in card and the desktop first-run setup card (`--glass`), blurred and
  dimmed under the web app shell (`bg` at 82 % over it). The desktop's main window draws no
  trails: it is a tool, and its chrome stays opaque. The artwork is plain strokes painted once — no SVG/CSS filters or masks
  in it (Safari re-runs them on every repaint), never animate its strokes, and no `backdrop-filter`
  over the whole content area.
- **Flat fallback:** with `prefers-reduced-transparency: reduce` or no `backdrop-filter` support,
  glass becomes a solid surface with its border, no blur. It is a complete, supported option.
- **Buttons never glow.** No blurred, coloured or outer shadow on a button; its only depth is the
  1px edge above.

### Color

- `brand-500` (`#ff6a00`) is the only brand color: the one primary button per view, progress, the
  highlighted chart value. Where you are is not coloured: the current area, page tab, row and the
  highlighted menu item are neutral (a flat fill, the label colour), so orange always means act or progress. Text on it is
  always the dark `on-brand` — white on orange fails contrast (2.9:1).
- Brand as text uses `link` / `brand-700`, never `brand-500` on white.
- Greys are pure neutrals, no blue tint (`desktop.css`). Every raised thing — a card, a tag, a
  filter chip, the selected tab, a toolbar button — has a 1px edge one step over its fill; the
  panel's own edge is a step quieter than a card's.
- Four text levels: content (`label`), meta such as dates and counts (`label-secondary`), hints
  and units (`label-tertiary`), the rail's icons (`label-disabled`). Never pure white.
- Status is **dot + word, never color alone**: `green-500` good/connected, `blue-500` informational,
  `yellow-500` waiting/paused, `red-500` failed/risk. Status text uses the -700 step.
- Scale steps: -100 backgrounds (tags, inline banners), -300 graphics only (never text), -500 the
  token itself (dots, chart series; not text on white), -700 text on white and on -100 tags, -900
  text on -100 banners.
- Desktop charts: one primary series in `brand-500`, a comparison series in `blue-500`; further
  series in `purple-500`, `green-500`, `yellow-500`. Laps compared are the exception: the lap
  shown solid in the label colour, the next dashed `blue-500`, then `purple-500`, `green-500`,
  `yellow-500`, the same on every page (the compare set, its charts, the rings on the pace chart).
  Web charts keep context in grey (see [Web app](#web-app)).
- No hardcoded hex in `app/desktop` or `packages/dashboard`. A missing token goes into the token
  file for both themes.

### Type

- Desktop, on every OS: Figtree — the 15px semibold toolbar title names the page, after its
  area in 13px secondary text (the
  in-content page `<h1>` is visually hidden and stays the accessible title), 14px semibold card
  titles, 13px/20px body, 12px captions, 11px semibold column heads.
- Desktop weights: 400 to read, 500 for emphasis (button labels, the picked segment or tab,
  `<strong>`), 600 for titles and big figures. NEVER 700.
- Web: the type styles under [Web app](#web-app) — 13px `callout` base on desktop, the 17px semibold
  toolbar title names the page, 14px semibold card titles, 11px caption column heads.
- Continuously changing values use tabular figures (`.tabular`).
- Inter and Saira Semi Condensed are the wheel dash's faces, compiled into its renderer; app UI
  neither bundles nor names them. Inter is for wheel labels, Saira Semi Condensed only for numeric
  values on the rendered wheel. Brand lettering is artwork, not a font choice.

### Shape and spacing

- Desktop: a 4px grid. 24px controls with 12px text and 6px corners (4px segments, tags and
  small items): buttons, fields and selects on a light fill with a `--control-stroke` hairline, the
  primary on brand with none; icon buttons have no fill until hover; a segmented control is a `--track`
  trough whose picked segment is lifted (its own fill and a hairline). Small buttons are 22px. Rows:
  32px list rows with no divider, hover and selection a rounded fill; 36–40px form rows; cards pad
  12px 16px, the page 16px 20px. Group heads over a page's rows or tiles are 28px, sticky, the
  name with its count after it (`.group-head`); a click on one, or T on a row in it, folds its rows
  away and back, the chevron before the name turning (`shell/GroupHead.tsx`). 10px cards, menus and popovers, 14px dialogs (`--radius-dialog`);
  filter chips, tabs and labelled toolbar buttons are pills (`--radius-pill`). The 2px focus ring
  sits 2px off the control.
- Web: the radius scale under [Web app](#web-app) — 6px controls, 10px cards on desktop; pills
  below 1024px.
- Chart bars: rounded on top only, square at the baseline, with a `separator` baseline.

## Glance readouts

A readout has a quiet label, a high-contrast value, and a subordinate unit in a stable position.
Whitespace and aligned baselines separate neighbouring readouts; dividers or grouped surfaces appear
only when spacing cannot prevent ambiguity. A metric is not automatically a card.

Readouts reserve space for their expected maximum format. Unit position and decimal precision stay
stable. Values update in place without bounce, count-up, reflow, pulse or glow. Missing, stale,
invalid and disconnected values keep their geometry and show `—` with an explicit connection state;
an old value is never frozen and presented as live. Primary values stay neutral at rest — orange
appears only when it adds interaction or state meaning.

## Choosing a control

### Decision procedure — top to bottom, stop at the first match

| # | If the control … | Use | Never use |
|---|---|---|---|
| 1 | navigates between app pages | The rail (desktop) · the sidebar, every page by name (web) | Segmented control, select |
| 2 | starts actions | 1–2 actions: buttons · 3+ related actions: **pull-down button** / CommandBar overflow | Select, segmented control |
| 3 | switches between **separate panes of content** on one page (2–6) | **Tabs** (desktop) · separate sidebar destinations (web) | Segmented control, select |
| 4 | steps through consecutive periods or ordered steps | **Stepper** ‹ › | Select with every value |
| 5 | turns one thing on/off | Switch (applies instantly) · Checkbox (in a form with a save action) | Segmented "On/Off" |
| 6 | filters with multiple selections | Filter chips | Segmented control |
| 7 | picks 1 of **2–5 short options** that change the presentation of the **same data** and are switched often — or, inside a form, 1 of 2–3 options that define the record type | **Segmented control (flat)** | Select, radio buttons |
| 8 | anything else: 6+ options, long/dynamic/user-generated labels, a form value with 4+ options, a rarely changed setting, tight space | **Select** with a sensible default | Segmented control |

Unbounded, data-driven option sets (laps, sessions, tracks) are lists, not dropdowns: a dropdown
grows past the screen once the corpus holds hundreds of entries.

### Segmented control vs. select

- MUST use a **select** when any is true: more than 5 options · any label longer than ~12
  characters · options come from data · a form value with 4+ options · the option set can grow.
- MUST use a **segmented control** only when all are true: 2–5 options · one-word labels · equally
  important · the user compares them by switching back and forth.

### Segmented control vs. tabs

- **Same data, different presentation** (period, unit, chart type, sort) → segmented control.
- **Different content** (another table, form or panel) → tabs / tab switcher. NEVER use a segmented
  control to swap whole panels.

### All selection controls

- Text-only OR icon-only per control — never both in one control. Exception: navigation carries an
  icon before or over every label (all or none), as the web sidebar's pages and the dash designer's sections; the desktop rail is icons with tooltips.
- Labels are short nouns; actions are verbs.
- Selections and actions never share one control.
- A choice always has a visible default; a select never starts empty unless the field is optional.
- Every control is keyboard-operable (radiogroup, tablist, combobox/listbox, menu) with a visible
  2px focus ring.

## Forms and dialogs — creating or editing a record

**Container**

- Create/edit of one record opens in a **ContentDialog** (desktop) or **Sheet** (web): a scoped task
  in the current context; the rest of the window is dimmed.
- One dialog at a time. NEVER open a dialog from a dialog — close the first, or use a stepped dialog
  / full page for long flows (> 8 fields or more than one step). Stepped dialogs draw their steps
  with a step indicator, not a "Step 1 of 3" line.
- Title = the task ("New plan", "Edit device") and follows the chosen record type.
- The title and a close X (top right) stay put above the content, the buttons below it, each
  split from it by a hairline; only the content scrolls (`shell/ContentDialog.tsx`).

**Fields**

- Order: the one required field first and focused on open, then the most-changed fields, optional
  fields last.
- Mark required fields only when they are the exception; optional fields say "Optional". NEVER use
  asterisks.
- Field width matches the expected input. Fields share a row only when they belong together and
  are short.
- Web sheet layout: labels above their fields, 16px between fields (`FormSheet`).
- Numeric values are right-aligned with tabular figures, the unit as a suffix.
- Measured values (lap times, fuel use) come from recorded data, not typed entry.
- Validate on blur, not on every keystroke; show the message directly under the field in
  `danger-text` with a red border. NEVER show errors before the first interaction.
- Context feedback informs but never blocks saving.

**Actions**

- Buttons bottom-right; exactly one primary, labelled with a verb ("Create", "Save"). NEVER "OK"
  or "Submit". "Cancel" sits left of the primary, so the primary is rightmost (the desktop footer
  reorders it visually; the DOM keeps the primary first). A "create another" checkbox, when
  offered, sits at the left of the footer.
- Enter = primary, Esc = Cancel. The primary is disabled until required fields are valid.
- Closing with unsaved changes asks "Discard changes?" with "Discard" (destructive) and
  "Keep editing".
- After saving: close the dialog and confirm with a toast; offer undo for reversible deletions
  instead of a confirmation dialog. Irreversible or high-consequence actions confirm first.

## Components

### Button

Variants: primary `brand-500` / `on-brand` · standard (`fill`) · subtle (text) · destructive.
Desktop uses `.button` + `primary` / `subtle` / `destructive`.

- **MUST:** one primary per view or dialog · icon-only buttons get an `aria-label` · labels are verbs.
- Actions in rows, cards, inspectors and flyouts are icon-only buttons (`.icon-button`, its label
  as `aria-label` and tooltip; `.destructive` for delete or remove). A text button stays for the
  view's one primary, a dialog's footer, the toolbar (the shell decides there), what resolves a
  problem or empties a state (Try again, Assign, Clear filters, an empty state's action, an
  infobar's actions, not its dismiss X), the only way to add or set up something that is not there yet (Add chart,
  Pick…), committing an inline edit (Save, Send, Connect), a picker that shows its value, a choice
  whose label is the content, and a way back named by its destination.
- **NEVER:** glow, blurred or coloured shadows (the 1px edge is the only depth) · white text on `brand-500` · a primary button for a
  destructive action · a destructive button as the dialog default.
- Placement: dialogs bottom-right · card headers top-right · toolbar actions are icon buttons,
  never primary on web. On the desktop a page's actions sit in the toolbar (see Toolbar / CommandBar).

### Pull-down button

A button that opens a menu of **actions** (not values); label is a verb with a chevron. Use for 3+
related actions. The label never changes after a choice. Destructive items go last.

### Search field

Web: a 28px flat field with the magnifier left, in the toolbar before the primary action
(a pill on phones). Desktop: the toolbar's trailing search field opens the command palette — Ctrl+K
on Windows, ⌘K on macOS.

- **MUST:** search as you type (debounced) · Esc clears · an empty result says so and offers a reset.
- **NEVER:** a separate "Search" button · two fields that search the same thing. On desktop the
  toolbar's field is the palette and goes anywhere; a list page narrows through
  [Filter](#filter) (a page not rebuilt yet through its strip field, `ListTools`), and Settings'
  explorer field its rows.
- Every search field in a page, flyout or dialog is `SearchField` (`shell/SearchField.tsx`): the
  magnifier inside the field, never beside it.

### Text field

Single-line input with a visible label; the placeholder is a hint, never the only label.

- **MUST:** width matches the input · `autocomplete` / `inputmode` set · validate on blur.
- **NEVER:** validate while typing · use a text field to pick from a known list (→ select) · put the
  unit inside the value (use a suffix).

### Date field

Typeable field with a trailing calendar button that opens a picker popover. Accepts typed input and
normalises on blur; defaults to today. NEVER three separate day/month/year selects.

### Select

The full field shows the value; the trigger on the right is a small icon button with a chevron-down.
Use for 6+ options, data-driven labels, saved form values, rare settings, or tight space. NEVER
make the whole dropdown a button, or use a select to switch panes. Desktop: every `<select>` opens
the app's dropdown (the menu flyout's look, the picked option ticked), never the OS list.

### Segmented control

Flat choice between 2–5 related options that change **how the current view is shown**. Equal-width,
text-only segments; on desktop the selected segment NEVER has a shadow, border, gradient or glass
(the web's selected segment carries `shadow-segment`, see [Web app](#web-app)). Renders as
`role="radiogroup"` with arrow-key navigation.

### Tabs / tab switcher

Switches between 2–6 separate panes of one page. Desktop uses `.tabs`: compact pills, the
selected one a neutral fill with a hairline, never orange; the web has none yet and
splits such panes into sidebar destinations. One per page, NEVER inside a card. View tabs — views
of the same thing, such as the lap detail's pages — sit after the name in the toolbar, + at their
end adds one; never full width. Renders as `role="tablist"` with `role="tabpanel"` panes. A window
whose sections are its whole content shows them as a rail instead
(the dash designer: Layout, Lap review, Pit limiter, Settings at the foot); arrow keys run down it.

### Switch

On/off for settings that apply immediately. Label on the left, describing the on state positively.
Inside a form confirmed by a save action, use a checkbox instead.

### Checkbox

A boolean that takes effect only when the surrounding form is confirmed. Label describes the
checked state positively. NEVER for an instant action.

### Navigation

Desktop: three levels (`styles.css`, the app frame). The rail is the app, a sidebar is an area's own
navigation, the panel is the content. Every page is one click on the rail.

- **Menu strip** (32px, every OS; `shell/MenuStrip.tsx`): across the top of the window on the
  window's colour, no line under it. At its left a 56px cell over the rail holds the Sprint mark,
  with no hairlines round it; then File, Edit, View, Session, Tools and Help — the same six on every
  page — as 13px neutral titles. Windows' caption buttons sit at its right end; on a Mac the traffic
  lights take the mark's cell (84px wide there, the mark hidden, as in the designer). It is the
  window's title bar: its empty part drags the window.
  The open or hovered title takes the neutral hover fill, never orange. Menus are the glass
  `.menu-flyout`, one look for every menu (the strip's, right-click's, a ⋯'s): small 11px group
  heads name the groups instead of separator lines, every item leads with its icon and ends with its
  key as a small key cap (`<kbd className="kbd">`), the highlighted item is a neutral fill, and a
  destructive item is red. A list of values to pick from (Filter's, Display's pickers, a lap list)
  ticks the picked one instead of an icon. An item that does not apply right now is greyed, never
  hidden, and a menu with nothing in it yet is greyed. Alt or F10 puts the keyboard on it
  (Left/Right between menus, Down opens, Enter runs, Escape backs out); opening a menu never takes
  the focus or the selection from the page. macOS's own menu bar keeps only its standard menus
  (Quit, Close, text editing, Window). One command registry (`shell/commands.ts`) feeds the strip,
  the palette and the keys; `shell/menus.ts` arranges it into the six menus and their groups, every
  command in one menu (Settings and Help also under Go to):
  - **File:** New plan… (Ctrl+N), New dash… | Import the game's results…, Import setups…, Import a
    friend's lap…, Share this lap… (the shown lap as a lap file) | Settings (Ctrl+,), Exit.
  - **Edit:** Undo, Redo | Cut, Copy, Paste, Select all | Find… (Ctrl+F, the sidebar's search).
  - **View:** Go to › every area (G then a letter), Back (Esc), Command menu (Ctrl+K) | Filter…
    (F), Display… (D), Edit page, Reset to Sprint's layout (the pages with Edit page: Overview, the
    lap detail) | Zoom in, Zoom out, Actual size, Full screen.
  - **Session:** see [Sessions](#sessions). **Tools:** Fuel calculator… | HUD while driving, Arrange
    HUD, HUD settings… | Open the pit wall, Share your driving…. **Help:** Keyboard shortcuts
    (Ctrl+/, Help's list), Help | Open debug window (development builds), Check for updates….
- **Rail: the app** (56px, under the strip; `shell/Rail.tsx`): 16px icons, each page's name as its
  tooltip, in groups parted by space, not lines or headings: Overview; Sessions, Plans, Setups;
  Dashes, Devices; Race engineer; Settings (with the update dot) and Help at the foot. Alt+1…7
  (⌘1…7) follow its order, and G then a letter goes to an area ([Keyboard](#keyboard)). Inactive icons are the dimmest text colour; the current one has a
  neutral fill and full colour, never brand colour. It is above navigation, not a sidebar: no names,
  no fold. There is no On track page: the session being recorded is the newest entry in
  [Sessions](#sessions), and the HUD is Tools' (HUD while driving, Arrange HUD, HUD settings…).
- **Panel: the content.** One panel inset 8px from the window's right edge, flush under the menu
  strip and 4px over the status bar (their own padding makes up the rest, so the gaps read alike), rounded, a `--layer-stroke` hairline
  round it, on `surface`: the 40px toolbar on top runs into the page with no line under it.
- **Sidebar: an area's own navigation** (248px, the explorer slot beside the rail;
  `shell/Explorer.tsx`). On the window's colour with its own hairline edge, rounded at the left and
  square at the right, where the panel goes square too, so sidebar and panel read as one shape. It
  names the area at its top (15px semibold, level with the toolbar's title), then its search, then
  what the area is made of under quiet 12px group heads, each folding its rows away on a click; rows are quiet (secondary) until they are
  where you are, with their value at the right; what stays put sits at its foot. Its search takes
  Ctrl+F (⌘F) and Escape clears it; the area's + (Add device, New dash) sits at the right of its
  name. Settings and Help have one (each its sheet's index, see [One-sheet
  pages](#one-sheet-pages-settings-help)), and so do [Devices](#devices), [Dashes](#dashes),
  [Sessions](#sessions) and [Setups](#setups); an item opened full width (a weekend, a setup) drops
  it. The other areas have none: Plans and Race engineer are one flat list with a property panel,
  the Overview a dashboard.
- **Every page opens the same way:** one strip under a hairline, no big heading on the sheet. A
  list page's strip is its filter sentences with the count at its right, shown once a filter is
  set ([Filter](#filter)); a list page not rebuilt yet keeps its tool row (`shell/ListTools.tsx`:
  search, filter chips, count, sort). An item's page's strip is its facts (car, track, day, glance
  readouts).
- **Status bar** (24px, along the foot of the window on its colour, no line above it): the game link (opens Help & diagnostics),
  the screen devices counted by state however many there are ("2 connected · 1 not found", each
  by name in the tooltip; opens Devices), then the account and the running build at the right.

Web sidebar: see [Web app](#web-app). NEVER put actions in navigation or nest deeper than one level.

### Keyboard

Desktop: every key runs a command of the registry (`shell/commands.ts`), so the menus show it and
Help's Keyboard shortcuts lists it. ⌘ takes Ctrl's place on a Mac (`shell/shortcuts.ts`).

| Key | Does | Key | Does |
| --- | --- | --- | --- |
| Ctrl+K | Command menu | Ctrl+F | Find (the sidebar's search) |
| G then a letter | Go to an area: O Overview, S Sessions, P Plans, U Setups, D Dashes, W Devices, R Race engineer | Alt+1…7 | The rail's areas in order |
| Esc, Alt+← | Close what floats, then up one level | Ctrl+/ | Help's shortcut list |
| ↑ ↓, J K | The next or previous row on a list page (Sessions, Plans, Setups, Dashes, the Devices sidebar) | Enter | Open the picked row |
| Space | Pick the focused row, as a click does | T | Fold or unfold the picked row's group |
| F | Filter | D | Display |

A key on its own never fires while typing in a field or inside a dialog or menu, and stays with the
button, tab or slider that has the keyboard (Space presses a button, arrows move a tab); a view that
handled a key (Esc closing its own popover) keeps it.

### Toolbar / CommandBar

Web: one frosted band — title, scope control and caption leading; icon actions, search and the one
primary action trailing (see [Web app](#web-app)).

Desktop: the toolbar has two zones; it is 48px, under the menu strip. The game link is not in the toolbar: it sits in
the status bar, so page controls never compete with it.

- Leading: the page's name as the title; on an item's page its path instead, "Sessions › Practice · 20:02 ⌄"
  (`shell/PageCrumbs.tsx`): the levels above are links back, the item is last and strongest, its
  sibling switcher beside it. Beside a sidebar that names the area, the toolbar names what the
  panel shows alone, never the area again (the picked device, the picked category of dashes). Below a page's top level a back chevron leads, up one level as
  Esc, Alt+← or ⌘[ (View › Back) goes (`shell/pageUp.ts`), never to the page visited before. No back button on
  the sheet itself.
- Trailing: the page's actions, then search. `PageHeader` moves its CommandBar here: secondary
  actions show icon-only with their label as tooltip (ghost icon buttons), groups are split by fixed
  space instead of dividers, and the one primary is a brand button. A toolbar button that keeps its
  label (`.button.subtle.tool`: Filter, Display) is a pill with a hairline, its label secondary
  until hover, and its key in a key cap after it (`<kbd className="kbd">`). The order is Filter,
  Display, the page's other actions, then the one primary last; views write them in that order, so
  the visual order is the Tab order.
  When the actions do not fit, the same items move to a row at the top of the content, and return once they fit with room to spare.
- A `detail` header — a title naming an item (the dash being edited), not the page — keeps its
  title and CommandBar in the content.

Everywhere:

- **MUST:** max. 4 icon actions, the rest in overflow · every icon action has a tooltip · views
  write one CommandBar in `PageHeader` and leave its placement to the shell.
- **NEVER:** a second toolbar row (the web's phone scope row excepted) · the app name as page title.

### One-sheet pages (Settings, Help)

A page that is read top to bottom rather than picked from: every section runs down one sheet in a
centred 720px column (`.sheet`), each a 14px semibold heading over its cards; the area's sidebar
is its index, marking the section in view as the page scrolls and jumping to one on a click
(`shell/sheetIndex.ts`). No tabs, no page per section.

- **Settings:** the sidebar is "Settings", a search (Ctrl+F, ⌘F), then the sections in their groups
  (You; Dash & wheel; App; Sprint web), each with its current value beside it. Each section is
  grouped rows: the label and a second line at the left, the control at the right, hairlines
  between. Every setting applies at once; risky ones confirm first. The search filters the rows
  themselves (by label, second line and keywords; a section whose name matches keeps all of its),
  keeping their section headings, and says so when none are left. Dashes keeps Dash settings (the
  alerts and Ack); colours, units and the rest are here.
- **Help:** Checks, Logs and Keyboard shortcuts, the sidebar's entries saying when something needs
  a look ("1 to look at", "1 error") and the driver guide at its foot. Checks list the game, then
  every wheel and screen with its picture, each problem saying what to do; Logs are flat rows (time,
  level, the line) with the level, a filter and refresh beside the heading, the build and the
  diagnostics folder (Copy path) under them. No primary button; updates live in Settings.

### Property panel

On the right of a page, for what is picked there (`shell/PropertyPanel.tsx`, `.property-split` in
`styles.css`): its picture, what it is or where it comes from over its name and one line, at most
three big figures, groups of facts and related items, and the one action at its foot. It is a
card beside the page's own column, the two scrolling apart, and fills the content's height so the
action stays at its foot. A view, never a form to save: a picker in it applies at once (`.property-picker`,
a menu with the current value checked).

### Filter

A list page's Filter (`shell/FilterBar.tsx`, the model in `shell/listView.ts`): the toolbar's
`Filter F` pill opens the properties the list filters by (Class, Car, Track…); a property folds
its values out under it, one property at a time, each with how many items it would leave and the picked ones checked, and the menu stays open
for several picks. What is picked reads as a sentence under the toolbar, "Track is Monza", "Car is
any of 2 cars": the verb flips is / is not on a click, the values open that property's menu again,
× removes it. Several sentences narrow together. The count at the strip's right says what is left
("3 of 7 plans"). F opens it, as does View › Filter…; a page without one greys that item. A filter
lasts while the page is open.

- **NEVER:** a search field or chips for what a sentence says · a filter that hides its own state.

### Display

How a list page looks, never what it holds (`shell/DisplayButton.tsx`): the toolbar's `Display D`
pill opens a popover of choices, each a picker that applies at once (Layout, Grouping, Ordering),
the properties the rows show as pills under "Shown", and "Reset to Sprint's layout" at its foot,
greyed while nothing differs. D opens it, as does View › Display…. It lasts while Sprint runs; a
choice settings already keep (Dashes' tiles or list) stays kept there. On a session page its
"Shown" pills are what the page shows (cards and charts), kept with the page.

### Edit page

A session page is Sprint's layout until you change it. Edit page (a toolbar pill) shows every
display's grip and, beside the page, what can be added to it ("Add to the page": a channel dragged
onto a chart or clicked, the cards clicked); Reset page returns Sprint's (greyed while nothing differs),
Remove page removes a page you added, Done ends it as the one primary. Out of it the page has no
grips or handles.

### Overview

A dashboard (`views/HomeView.tsx`, its figures from `views/OverviewDomain.ts`). The toolbar holds
the time range (a pill, Last 30 days; 7 days to all time), Edit page and the primary: Open the
running session, Open last session while the game is closed, Import the game's results before there
is any. Under it the quick navigation, fixed: one strip of the features (Sessions, Drive against a
lap, Fuel calculator, Dashes, Setups, Race engineer), each with what it holds now ("2:04.880 · Ada
Brandt", "Not linked") and opening its feature. Then the widgets: four figures (time on track, laps,
personal bests, clean laps) and a grid of charts two wide: time on track per week (per day or month
as the range needs), your best lap per session at the track you drive most against the fastest
friend's, time per track, your best per track against your friends. Each has ⋯ (change it to another
of its kind, remove it); [Edit page](#edit-page) moves them and adds one (a calendar of the days
driven, among others), and Reset to Sprint's layout returns the default. The layout and the range
are kept on this computer. Clean laps are the laps that count by the run-pace rule (no out, in or pit
laps, within 107 %). Charts draw yours in the label colour and a friend dashed in the compare set's
blue; no orange, no class colours; every bar and dot has a tip. A chart with nothing in the range
says so and offers Show all time.

### Devices

No overview page. The sidebar is "Devices" with its search and + (Add device), then the devices
themselves grouped Wheels and Screens, each row its picture, name and status (Connected, Not found,
Off). Picking one shows its page: the toolbar names it, with Turn off (Turn on, the primary, while it
is off) and Remove; under the heading (picture, the name renamed in place, status and frame rate,
the hardware) sit the tabs Screen, Output and Controls. The page opens on the first device; with
none, an empty state offers Add device.

### Dashes

The sidebar is "Dashes" with its search and + (New dash), then All dashes and the categories, each
with its count, the built-in ones first and your own marked "yours" (right-click renames or deletes
one); Dash settings (the alerts every dash shares and their Ack; colours stay in Settings) sits at its
foot, and opens inside the designer too (Settings › Alerts and Ack, the lap review's and the pit
limiter's bell), never by jumping to the main window. The toolbar names the picked category, then Filter (screen, category), Display (tiles or
list, grouped by category or not, by name or screen size, screen and page count shown or not),
Import… and New dash, the primary, last. The dashes are grouped by category, each a still of its
first page (a picture, never live) with its name, screen size and page count. A click picks one for the property panel: a large still,
its screen, its category as a picker, its pages by name, then Duplicate… and Open in the designer
(its own window). Enter or a double-click opens the designer, right-click is the dash's menu, Delete
asks to delete it. Every dash has one category and none is a default; nothing about devices shows
here, a device picks its dash on its own page. Scopes and variants live in the designer.

### Dash designer

Its own window (`designer/DashDesigner.tsx`), in the main window's levels; the canvas, the grid, the
one dash look and the widget rules are [`dash-rendering.md`](../internals/dash-rendering.md)'s. On
the window's colour: the rail (Layout, Lap review, Pit limiter; Settings at its foot), the window's
left column from the Sprint mark at the top to the status bar; the title bar right of it, holding
the scope as a path (Device › Game › Class › Car) with View and undo/redo at its end; the status bar
(where the dash is used, its versions, saved). Each level of the path opens the app's dropdown
(`.menu-flyout`: the picked one ticked, "Own version" beside the choices that have one), never a
native select's list. Under the title bar one rounded panel with a hairline: the Layout section's
pages as tabs in the pit wall's look as its toolbar (the idle page first; ⋯ and × on the shown tab;
+ at the end adds a page or the idle page; drag a tab to reorder, double-click renames), another
section's name in their place; under them the widget library, the canvas and the inspector side by
side, flat on the panel and parted by hairlines. The page tabs run the panel's full width, the one
exception to view tabs sitting after a name.

### Sessions

Three steps: the list picks what to look at, an entry's page says how it went, the lap page says
where the time went. The session being recorded is the newest entry ("Still running"); its page
fills as laps complete.

- **List.** The sidebar is "Sessions" with its search and import (the game's results), then the
  cars by class with their entry counts, and "Shared with you" (the laps friends sent, with Import a
  friend's lap…) at its foot. The toolbar names the picked car, then Filter (track, type, driven)
  and Display (newest or fastest first; day, laps and best lap shown or not). The car's tracks are
  sticky group heads (flag, name, the layout where the circuit has several, your best), their
  entries grouped Weekends, Race, Qualifying, Practice. A plan's sessions are one entry, the
  weekend, named after the plan with its sessions beside the name; a plan holds the sessions driven
  while it was armed or tracking, and only while it exists and is not a draft again. Any other
  session is its own entry, named by its day. A click picks an entry for the property panel: what it is over
  its name, car, track and when, best lap, laps and sessions (a lone session: runs), its sessions
  with their laps and best, its conditions (weather from how wet the line was, the layout), and
  Open at its foot. Enter or a double-click opens it.
- **Entry page.** Full width, the sidebar gone, the path "Sessions › name", Compare runs and the
  primary Open best lap (the entry's fastest lap with a line). The strip holds its facts: car,
  track, day, weather, the setups driven, the origin unless recorded, the totals at the right. Its
  centre is one pace chart: every lap a dot, faster higher; the sessions as bands side by side, on
  the panel's colour (a lone session is one band); a run's clean laps joined; out, in and pit laps,
  a race's start and laps far off the pace hollow on the floor with their name, breaking the line (as
  a missing lap does); a neutral ring on each run's best, never a compare colour; a friend's best
  here a dashed `--blue-500` line across, named. A
  dot's tip gives its lap, its time against the entry's best, its sectors and what a click does. A
  click opens the lap; Shift+click adds it to the compare set (or takes it out) and rings it in its
  line colour, the one it keeps on the lap detail; a lap with only its time opens nothing. Under the chart a card per session, its best and one telling figure
  (practice: the spread of its clean laps; qualifying: against your practice best; race: the tyre
  drop a lap). A card focuses the chart on its session; a focused or lone session adds its run
  sheet, whose runs Compare runs takes. The lap tables come last, never the page's centre.
- **Lap detail.** Full width; the toolbar "‹ Practice" (back to the entry's page, focused on that
  session), then the workbook's pages as view tabs: Summary, Driving, Tyres, Brakes, Energy, and +
  adds one (`views/AnalysisWorkbook.ts`). 1–9 and Session › Next page, Previous page switch them;
  Display and [Edit page](#edit-page) change one. Each page is cards (Where the time goes, the track
  map, the car) over one full-width chart stack on lap distance with one cursor. Under the toolbar,
  the compare set: the lap shown, then up to four more, each a pill in its line colour opening its
  session's laps (pick one to swap it, or Remove from compare); then + Lap; at the right the run and
  the lap before, fastest and after (`[` ⚡ `]`). Every lap of the set is in every chart, the gap
  chart a line for each; the map, Where the time goes and the settings lanes compare the shown lap
  with the next. A lap opens against your best
  here; the set stays while you go back to the entry and clears with another entry.
- **+ Lap** (Ctrl+L, Session › Add a lap to compare…): a popover under the button, its search line
  first with the car and track it is limited to as chips, then one list — Suggested (your best here,
  the fastest friend), This weekend, Earlier at this track, Friends — each row who, what and when,
  time and gap to the shown lap ("In the set" for one already there). Enter or a click adds,
  Shift+Enter or Shift+click replaces the shown lap, Esc closes.
- **Session menu:** Open best lap, Lap before, Lap after, Fastest lap | Add a lap to compare…,
  Remove from compare (the last added), Drive against this lap | Next page, Previous page — each
  greyed where it does not apply.
- **Driving against a lap.** Session › Drive against this lap (also a lap's ⋯ and the lap page)
  makes it the HUD's. Tools › HUD while driving shows the HUD over the game, Arrange HUD puts its
  windows up on the monitor to move, and HUD settings… names the lap and sets how much track it
  shows. A game in exclusive fullscreen hides the HUD; a toast says so.

### Plans

A plan says what to aim for in a race and the fuel it takes. It follows the game: no arm or start.
The host arms the newest plan made for the car and track the game is at, opens qualifying and
the race as the game reaches them, and finishes the plan once the game leaves its race (another
session, the menu, or another car or track, for 5 s). Three subtle buttons show only while they
apply, in the plan page's toolbar and at the property panel's foot, and in Session › Plan: Not
this one on an armed plan, Finish on a tracking one, and Follow this plan on a draft at the game's
car and track while no plan is active (after Not this one, or once a plan ended there).

- **List.** No sidebar: one flat list, Coming up then Done as group heads, each row the plan's name
  with its race kind, the track, where it is (the session the game is in, "Not driven yet", or
  "Finished · 14 laps"), the race's length, the race target and when. Filter (race kind, class,
  car, track) and Display (grouped by coming up and done, race kind, track or not; newest first, by
  name or track; the columns shown); Plan settings, then New plan, the primary. A click picks a
  plan for the property panel: what it is for over its name, car and track, three figures
  (qualifying target, race pace, the race's energy or else its fuel), its sessions with where each
  stands, its rules, and Open plan at its foot. Enter or a double-click opens it, Delete asks to
  delete it, right-click is its menu.
- **Plan page.** Full width, the toolbar's path "Plans › name", with Delete… and Open weekend (the
  plan's weekend page in Sessions, once the plan has driven a session). The sessions run down the page as steps (Practice,
  Qualifying when the plan has one, Race) on a line filled in brand orange up to the session the
  game is in; a session the plan passed without a lap reads "Not driven", never Done. Each step is a card: its one figure and where it comes from (Practice: best lap and
  clean pace; Qualifying: the target lap; Race: the target pace), then its facts, and Change (or
  Pick…) for a target. Targets come only from driven laps, never a typed time.
- **Facts as tiles.** Small tiles in a row, each its icon, a big figure and one line under it:
  Practice has Laps, Energy (a lap's share, laps on a full charge) and Fuel (a lap); Qualifying has
  Gap (the target against your practice best) and Delta (on the wheel, against the target lap); the
  Race has Length, Energy, Fuel and Stops. The race's Energy tile holds a meter: what the race takes with its
  spare laps against what the race allows ("96 %", "of 100 % · 1 lap spare"). Energy's icon is a
  bolt in `--blue-300`, fuel's a pump in `--red-300`, the wheel's colours for them. Energy shows
  only on a car the game reports virtual energy for (the data decides, not a class list); a car
  without it shows fuel alone.
- **Properties.** The plan page's property panel holds its properties, each a picker that applies at
  once (race kind, length, qualifying, tank, energy, spare laps; car and track stay what the plan
  was made for), and its notes, saved on leaving the field. There is no Edit dialog.

### Setups

Setups stay in step with the game's setup folder: what Sprint changes, adds or copies is written
there, what the game saves shows up here, and every save keeps a version.

- **List.** The sidebar is "Setups" with its search and + (add files), then the cars by class, each
  with its count. The toolbar names the picked car, then Filter (track, category, conditions,
  style), Display (newest first or by track; laps, best lap and saved shown or not) and New setup,
  the primary, which adds files too: a setup comes from a file or the game. The car's setups are
  grouped Race, then Quali, then "Not sorted" for those without a category, one row per track; its
  variants (Dry or Wet, Esport or Safe) are pills in the row, the picked one filled, and the row's
  figures are the picked one's. A + after the pills (on the picked row, or under the pointer or the
  keyboard) lists the four variants, those the track has ticked and greyed; one copies this setup
  into a new file named after it. A click picks a setup for the property panel: what it is over its
  name, car and track, best lap, median and laps, its category, conditions and style as pickers that
  apply at once, when the game file was saved, how it drove against the track's other variants, and
  Open setup at its foot. Enter or a double-click opens it; right-click is its menu (Open setup, New
  variant from this, Export…, Delete); Delete deletes it at once. There is no setup compare.
- **Delete** moves the file to the recycle bin and keeps its versions in Sprint; a glass bar at the
  page's foot says so with Undo (Ctrl+Z, ⌘Z) for ten seconds. A setup deleted in the folder leaves
  the list too.
- **Adding files.** Drop `.svm` files or a setup shop's zip anywhere on the window (a `.sprintlap` or a lap's `.csv`
  dropped the same way opens on Sessions; `shell/fileDrop.ts`), or pick them (the sidebar's
  +, New setup, File › Import setups…). The "Add setups" dialog reviews them before anything is
  written: each file with its track as a picker (from the zip's folders or the name; dashed "Pick a
  track" when neither says) and what it is as (category and variant from the name, else Not sorted);
  a file named as a setup already at that track says it becomes its new version. Its primary adds
  the files with a track.
- **Setup page.** Full width, the sidebar gone, the path "Setups › name". Every section (Power,
  Wheels & brakes, Suspension, Dampers, Chassis & aero) runs down one sheet as a card under a "Find a
  value" line; the section names at the left are its index, following the scroll, a dot on a section
  with unsaved changes. Each value is a stepper (‹ value ›; ← → step it too) per side, Front and
  Rear, an axle's two corners moving together; a changed one carries a hairline and says what it was
  ("was 52 mm"). A step no setup for the car was saved at reads from the nearest named one ("P2 + 1").
  Changes are a draft: the toolbar says how many are not saved, with Discard and the primary "Save to
  the game"; leaving with a draft asks first. The property panel holds the properties (category,
  conditions, style as pickers, the file), On track (best, median, laps, against the other variants)
  and the versions, newest first, each saying what it changed and whether the game or Sprint saved
  it; the draft heads them as "Not saved yet". A version opens read-only with "Show now"; Export… at
  the panel's foot saves the version shown elsewhere.

### Race engineer

The page is the live link, with no sidebar: there is only ever one link, and the pages belong to the
pit wall, its own instrument in its own windows. Not linked, the page offers the two ways in (Watch a
driver, Share your driving); while the codes are traded, the steps. Linked as the engineer, the
toolbar's primary is Open the pit wall; the page says who you are watching (car, track, session,
lap), then flat rows: the pit wall's pages (their tiles, on the wall or in their own window, with New
window or Bring forward) and what was sent to the driver, each with what became of it. Linked as the
driver, the rows are what you share (the telemetry, and the session plan as a switch) and what your
engineer sent. Linked either way, the property panel holds the link: its status, the connection
(route, delay, telemetry rate, loss), on the engineer's side what the driver shares (session plan,
radio), and Disconnect at its foot.

### Context menu

Glass menu for actions on the current item (right-click, Shift+F10, "…"), in the menus' one look
([Navigation](#navigation)). Most frequent first, groups named by small heads (never separator
lines; a menu of one group needs none), each item with its icon and its key as a key cap,
destructive last in danger text. The same actions MUST be
reachable another way. NEVER put value selections in a context menu.

### Notification and InfoBar

Notifications report something important the user did not trigger; at most one visible, auto-hide
unless they carry actions. Persistent page-level states use an inline InfoBar (`.infobar`). Form
errors belong at the field, never in a notification.

- The InfoBar is a flat inline alert: the status tint, bold title and message in the tint's text
  colour (`--infobar-*-text`), led by a small status icon disc.
- A state that is informational and offers no action is an indicator, not a banner. The game
  link is the status bar's first item; Help & diagnostics lists it
  first in its Checks, with the source's own reason when it is not live.

### Toast

Short-lived confirmation of the user's own action: one line, past tense, optional undo. NEVER for
errors that need action; never stacked.

### Status

8px dot + word, the same color and word for the same state everywhere. Tags use the -100 tint with
-700 text, except racing class tags, which look the way the series paints them: a solid -700 fill
with white `on-class` text in both themes (Hypercar red, LMP2 blue, LMP3 purple, LMGT3 and GT3
green, GTE orange); ELMS's LMP2 reads "LMP2" with an orange corner at the top right, like a bookmark (its
tooltip says "LMP2 ELMS"). Counters are red pills (`red-500`, white text). NEVER color alone; at most one badge per
row. The one exception is a connected screen device in the status bar: its name and a green dot,
the word in its tooltip and accessible name (any other state shows its word).

### KPI card

Desktop: label, large value with unit, and a delta line or meter. Four per row at most. The web
uses a hero metric and metric strips instead (see [Web app](#web-app)). NEVER invent sample numbers
in production; NEVER put a chart inside a KPI card.

## Content

- English copy. Short labels, nouns for segments, verbs for actions. No emoji.
- No redundant captions: the page title (the toolbar) names the page; headers carry status
  and actions only.

## Iconography

Line icons on a 24px grid, consistent stroke, round caps and joins, `currentColor`.

## Accessibility

- Text meets 4.5:1 on its ground in both themes; `label-secondary` is the lightest allowed text color.
- 2px focus ring on every focusable control; focus is distinct from
  selection.
- Status is never color-only.
- Dialogs trap focus and return it to the trigger on close.

## Web app

The web app (`web/`) runs one system end to end: tokens in `packages/tokens/web.css`, their
Tailwind mapping plus the type and radius scales in `web/app/globals.css`, shadcn/ui primitives
(Radix) in `web/components/ui/`, and the app patterns in `web/components/app/`. Pages compose
those; they never restyle a primitive or rebuild a control inline. The Tailwind palette, radii and
text sizes are cleared, so a class outside the system compiles to nothing. Copy is English; icons
are Tabler line icons (1.8 stroke, 2 at 16px).

**Fixed, outside the system:** the sign-in page (`web/app/sign-in/`, styled only by its own
`sign-in.css` with the `--signin-*` tokens) and the light-trails artwork
(`web/components/Backdrop.tsx`). Both keep their look when the system changes;
`web/app/styleContract.test.ts` keeps the sign-in styles scoped to the page.

### Two scales

From `lg` (1024px) the desktop scale is dense: 28px controls, 36px rows, smaller type and radii.
Below `lg` the phone scale keeps touch sizes: every control is a pill of at least 44px, type and
radii are larger, the sidebar becomes a glass tab bar at the bottom. The type and radius
utilities read variables that switch at the breakpoint, so a class names a role, not a size.

| Type | Desktop | Phone | Use |
| --- | --- | --- | --- |
| `text-display` | 44/48 semibold | 40/44 | A page's one hero number. |
| `text-large-title` | 24/30 semibold | 34/41 | Stand-alone page titles. |
| `text-title-1` | 22/28 semibold | 28/34 | Section headings. |
| `text-kpi` | 22/28 semibold | 32/38 | Metric-strip values. |
| `text-title-2` | 17/22 semibold | 22/28 | The page title in the toolbar. |
| `text-title-3` | 15/20 semibold | 20/25 | Sheet and large card titles. |
| `text-headline` | 14/20 semibold | 17/22 | Card and list titles. |
| `text-body` | 13/18 | 15/21 | Body copy. |
| `text-callout` | 13/18 | 14/20 | The default: tables, sidebar items, buttons, inputs. |
| `text-footnote` | 12/16 | 13/18 | Help text, metadata, menu items, segment labels. |
| `text-caption` | 11/14 semibold | 12/16 | Column heads, field labels, tags, sidebar section headers. |

Radii (desktop / phone): `xs` 4/6 tags, checkboxes, chart bar tops · `sm` 6/8 every desktop
control and menu item · `md` 8/12 control groups, segmented tracks, tooltips, banners · `lg`
10/16 cards and menus · `xl` 14/18 sheets · `full` XL buttons, toasts, every phone control.
Containers are concentric: a radius-sm control plus 2px track is radius-md. Spacing uses
Tailwind's 4px scale: 16px card padding and gap between cards, 20px content gutter.

### Surfaces and elevation

- **Borders at rest, shadows for what floats.** Cards are `surface`, barely off `bg`, with a 1px
  `separator` edge and no shadow (`shadow-e1` is `none`). NEVER separate a card from the page by a
  big fill step; the hairline does that. Inputs, buttons and tables are flat.
- Elevation: `e1` cards · `e2` the toolbar once content scrolls under it · `e3` menus, select
  lists, tooltips, toasts · `e4` sheets. Every layer at e2 or above has a 1px `floating-border`.
- **Glass** (`.glass`: `glass-bg` + 14px blur + `floating-border` + `e3`) only on small floating
  chrome: menus, select lists, toasts, the phone tab bar. **Solid** (`.floating`) wherever
  content sits: chart tooltips, sheets. Sheets dim the page (30 % black, 50 % in dark).
- **Shell chrome over the backdrop.** The sidebar (`.chrome`) and the toolbar band
  (`.toolbar-band`) are glass whose fill opacity and blur come from the Glass setting
  (`--chrome-opacity`, `--chrome-backdrop`); the content area (`.content-veil`) is `bg` at 82 %
  over the ambient trails. Cards and every other content element stay opaque. Never put a
  `backdrop-filter` over the whole content area.
- **Flat fallback:** with `prefers-reduced-transparency: reduce` or without `backdrop-filter`,
  glass becomes `surface-floating`, the chrome solid, the veil opaque, and the toast a solid
  inverse pill. Under `forced-colors` every floating layer is `Canvas` with a `CanvasText` edge.
- **Motion** comes from the Motion setting: `--motion` drives every transition and entrance
  (Tailwind's default duration is `--motion-fast`; animated primitives use `duration-(--motion)`),
  0 turns it off, and `prefers-reduced-motion` forces 0. Animations are finite and triggered.

### Colour

- `brand-500` is the one primary button per view, the active sidebar icon, meters, the
  highlighted chart series and the menu highlight; text on it is `on-brand`. Brand as text is
  `link`. Buttons never glow.
- Status is dot + word (`StatusDot`): `green` good, `blue` informational, `yellow` waiting,
  `red` failed. Tags and icon tiles use the tints in `web/lib/tone.ts`: -100 with -700 text in
  light, the -500 at 20 % with -300 text in dark. Inline banners (`Alert`) use -100 with -900 text.
- **Charts:** the series the chart is about is `brand-500`; context (other periods, comparisons)
  is `chart-muted`, the still-running value `chart-muted-strong`. Categorical charts use the -500
  scales, at most five. Lines 2px, bars ≤ 24px with radius-xs tops on a `separator` baseline,
  3–5 solid gridlines, dashed lines only for a target reference. Label only the maximum or the
  reference; the rest is in a solid tooltip that follows pointer and keyboard. Every chart has a
  screen-reader table. Few points: `ColumnChart` / `ChartFrame` in `components/app/charts.tsx`;
  dense series (telemetry): the Recharts `ChartContainer` in `components/ui/chart.tsx`.

### Layout

A 224px sidebar (56px collapsed rail, state kept per browser) beside the content, with the 48px
toolbar band on top. Desktop pins the sidebar and scrolls the content pane; phones scroll the
document.

- **Everything belongs somewhere.** Title, scope control (a `PeriodStepper` or `Segmented`), its
  caption, icon actions, the page's search and its one primary action go into the toolbar through
  `PageHeader`. Hints and empty values live inside the card they explain; nothing sits loose
  between cards.
- **Composed, not stacked:** desktop content is a grid (2fr + 1fr, or 1fr + 1fr); cards in a row
  share their height; phones stack them in reading order.
- **One answer first:** a hero metric on an overview, the table on a list page, the form on an
  edit page. At most one `display` number per page.

| Page type | Shape |
| --- | --- |
| Overview | Hero metric over its chart (2fr) beside the most recent list (1fr) · a full-width `MetricStrip` · secondary lists. |
| List | One `DataTable` card, filtered from the toolbar search; optionally a metric strip of totals above. |
| Settings | `SettingsSurface`: one column, max 720px, one `SettingsSection` list card per topic. |

### Components

- **Sidebar** (`components/app/sidebar.tsx`): 28px rows, icons `label-secondary`, text `label`;
  the active row is `fill-strong`, semibold, with a `brand-500` icon and `aria-current`. Section
  headers are caption buttons that fold their section (kept per browser; the section holding the
  current page always opens). The footer is the `ProfileMenu`: Settings and Sign out live there
  and nowhere else on desktop.
- **Toolbar** (`ToolbarFrame` in the shell, filled by `PageHeader`): title (`title-2`, never the
  app name), scope, caption · then icon actions in a `ToolbarGroup`, the search, the primary
  action last as a primary M button (an icon button on phones). It lifts to `e2` once content
  scrolls under it.
- **Buttons** (`ui/button.tsx`): default (primary), secondary, outline, text, ghost,
  destructive; S 24 · M 28 · L 32 · XL 36 pill. One primary per view, never for a destructive
  action; icon-only buttons get an `aria-label`.
- **Fields:** `Input` and `SelectTrigger` are flat 28px `fill-strong` fields with no edge at rest;
  focus lifts them to `surface` under the focus ring (desktop: `--input-fill`, the same step);
  `TextField` adds the label above and validates on blur (message in `danger-text` under the
  field). `FormSelect` for fixed option lists. `Switch` applies at once; `Checkbox` waits for Save.
- **Segmented** (`components/app/segmented.tsx`): 2–5 text options, 24px segments of at least
  72px; the selected one is `segment-selected` + `shadow-segment`, semibold. A flat
  `fill-strong` track in content, a pill on `toolbar-fill` in the toolbar.
- **Metrics:** `HeroMetric` (label, `display` value, one supporting line, its chart under it)
  and `MetricStrip` (up to five cells in one card divided by hairlines, value `text-kpi`, optional
  note and meter). A missing number is `—` in `label-disabled`; never invent one.
- **Lists and tables:** `Group` + `Row` for lists, `DataTable` for tables — 40px card header
  with no line under it, its action ("Show all") quiet in `label-secondary` with a trailing arrow,
  caption column heads, 36px rows divided by hairlines, figures right-aligned and tabular. Rows are
  flat inside one card; a row that navigates ends in an arrow (`Disclosure`), not a chevron. What
  a row only shows opens in a `DetailSheet`.
- **Sheets** (`components/app/form-sheet.tsx`): create/edit in a `FormSheet` (title, fields with
  labels above, Cancel and the submit action bottom-right, errors inside the sheet);
  read-only inspection in a `DetailSheet`. Solid, `e4`, `radius-xl`, inset 8px, from the right.
- **Feedback:** a confirmation of the user's own action is a toast via `useToast()` (glass pill,
  bottom centre, ~4 s, `role="status"`). A failure stays inline as a destructive `Alert` in the
  view that raised it. Empty cards show `EmptyState` (brand-tinted icon tile, headline, one line,
  optional action); a page whose data could not load shows `Unavailable` (`ErrorState`, red tile,
  Try again).

### Web token roles

What each token in `packages/tokens/web.css` is for; the values live only there. Scales
(`brand`, `green`, `red`, `yellow`, `blue`, `purple`) are the same in both themes: -100 tints,
-300 graphics (and dark-mode tint text), -500 dots, icons and chart series, -700 text on
`surface` and on -100, -900 text on -100 banners.

| Token | Role |
| --- | --- |
| `bg` | Page background. |
| `surface` | Cards, lists, tables, inputs; sits on `bg`. |
| `surface-floating` | Menus, tooltips, sheets; under glass at 85 %. |
| `sidebar-bg` | The sidebar's fill, at the Glass setting's opacity. |
| `fill` | Secondary button, hover, selected row, small icon boxes inside fields. |
| `fill-strong` | Text fields, selects and search fields; active sidebar item, segmented track in content, switch off. |
| `separator` | Hairlines between rows, card borders, sidebar edge, toolbar bottom edge. |
| `border` | Outlined-button borders. |
| `border-control` | The edge of checkboxes and the off switch (≥ 3:1). |
| `floating-border` | The 1px edge of every layer at e2 or above. |
| `meter-track` | The unfilled part of a `brand-500` meter. |
| `chart-muted`, `chart-muted-strong` | Context series in charts; the still-running value. |
| `label` | Primary text and icons. |
| `label-secondary` | Secondary text, column heads, inactive sidebar icons (≥ 4.5:1; the lightest text colour). |
| `label-disabled` | Disabled text and empty values only. |
| `on-brand` | Text and icons on `brand-500`. |
| `link` | Links and text buttons. |
| `success-text` / `danger-text` | Positive / negative values; `danger-text` also errors and destructive menu items. |
| `segment-selected` + `shadow-segment` | The selected segment. |
| `focus-ring` | The 2px focus ring, offset 2px, on every focusable control. |
| `toolbar-fill` | The fill of controls inside the toolbar band. |
| `glass-bg`, `glass-blur` | Glass fill (`surface-floating` at 85 %) and its blur. |
| `shadow-e1` … `shadow-e4` | Elevation; e1 is `none`. |
| `signin-*` | The sign-in page only: its background and dialog-glass card. |
