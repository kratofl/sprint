/**
 * How a window's chrome is drawn for the OS theme. Pure, so the decision is testable without
 * Electron; `main.ts` applies the result.
 *
 * Every OS wears the one Sprint look: a solid window in the brand's background colour (no Mica,
 * no vibrancy: the brand canvas is the same everywhere). On Windows and Linux the overlaid caption
 * buttons sit on whatever the window's title bar is: the main window's menu strip or the dash
 * designer's title bar, both on the window's colour (`caption.strip`), or another window's toolbar
 * (`caption.toolbar`), with `symbol` as their glyph
 * colour. macOS's traffic lights draw their own colours and use none of these but the background.
 */
export type WindowChrome = { background: string; caption: Record<CaptionSurface, string>; symbol: string }

/** What a window's caption buttons sit on: the main window's menu strip, or a toolbar. */
export type CaptionSurface = 'strip' | 'toolbar'

/**
 * Chrome colours for the OS theme. The main process cannot read CSS custom properties, so token
 * values are repeated here: `--window`, `--sidebar` (the menu strip), `--toolbar` and `--label` in
 * @sprint/tokens/desktop.css.
 */
export function windowChrome(dark: boolean): WindowChrome {
  return dark
    ? { background: '#09090a', caption: { strip: '#09090a', toolbar: '#121213' }, symbol: '#ededee' }
    : { background: '#fafafa', caption: { strip: '#fafafa', toolbar: '#ffffff' }, symbol: '#181819' }
}
