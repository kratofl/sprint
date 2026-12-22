/**
 * The OS the renderer runs on, for the two things that differ there: the keyboard shortcuts (Ctrl
 * or ⌘, shell/shortcuts.ts) and, on a Mac, room in the title bars for the traffic lights. The look
 * is the same everywhere. Electron puts `platform=mac|windows` into every window's query
 * (electron/main.ts); anything else, including a plain browser preview without the parameter, is
 * `windows`. Parsed once at load: the platform never changes while the page lives. main.tsx mirrors
 * it onto `<html data-platform>` for CSS.
 */
export type Platform = 'windows' | 'mac'

export const platform: Platform = new URLSearchParams(window.location.search).get('platform') === 'mac' ? 'mac' : 'windows'
