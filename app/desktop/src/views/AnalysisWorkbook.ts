import { DEFAULT_LAP_LAYOUT, chart, parseLapLayout, storedLapLayout } from './AnalysisLapLayout'
import type { LapLayout } from './AnalysisLapLayout'

/**
 * The lap detail's workbook: its pages, each a layout of cards over charts (`AnalysisLapLayout.ts`),
 * shown as view tabs after the session's name. Sprint ships five pages that work without setup;
 * the driver changes any of them (Display, Edit page) and Reset page returns Sprint's, and + adds a
 * page of their own, which starts as Sprint's Driving page and can be removed again. One workbook
 * for every lap, per viewer. Pure: the view keeps it in state and browser storage.
 */

/** A page of the workbook. A page Sprint ships has its id from `SPRINT_PAGES`; one the driver added has its own. */
export type WorkbookPage = { id: string; name: string; layout: LapLayout }

export type Workbook = { pages: WorkbookPage[] }

const SUMMARY: LapLayout = { ...DEFAULT_LAP_LAYOUT, corners: true, map: true, car: false, items: [chart('speed'), chart('throttle'), chart('brake')] }
const TYRES: LapLayout = { ...DEFAULT_LAP_LAYOUT, corners: false, map: false, car: true, items: [chart('tyreTemp'), chart('tyrePressure'), chart('tyreWear')] }
const BRAKES: LapLayout = { ...DEFAULT_LAP_LAYOUT, corners: false, map: true, car: true, items: [chart('brake'), chart('brakeTemp'), chart('speed')] }
const ENERGY: LapLayout = { ...DEFAULT_LAP_LAYOUT, corners: false, map: false, car: true, items: [chart('energy'), chart('fuel'), chart('rpm')] }

/** Sprint's pages, in order: the layout each starts with and Reset page returns. */
export const SPRINT_PAGES: readonly WorkbookPage[] = [
  { id: 'summary', name: 'Summary', layout: SUMMARY },
  { id: 'driving', name: 'Driving', layout: DEFAULT_LAP_LAYOUT },
  { id: 'tyres', name: 'Tyres', layout: TYRES },
  { id: 'brakes', name: 'Brakes', layout: BRAKES },
  { id: 'energy', name: 'Energy', layout: ENERGY },
]

export const SPRINT_WORKBOOK: Workbook = { pages: [...SPRINT_PAGES] }

/** Whether Sprint ships the page (it can be reset, not removed). */
export const isSprintPage = (id: string): boolean => SPRINT_PAGES.some((page) => page.id === id)

/** The layout Reset page returns: Sprint's for its own pages, Sprint's Driving page for one the driver added. */
export const sprintLayout = (id: string): LapLayout => SPRINT_PAGES.find((page) => page.id === id)?.layout ?? DEFAULT_LAP_LAYOUT

/** Whether the page differs from Sprint's, so Reset page has something to do. */
export const pageChanged = (page: WorkbookPage): boolean => JSON.stringify(page.layout) !== JSON.stringify(sprintLayout(page.id))

/** The page by id, or the first when there is none such (a page removed meanwhile). */
export const pageOf = (book: Workbook, id: string): WorkbookPage => book.pages.find((page) => page.id === id) ?? book.pages[0] ?? SPRINT_PAGES[0]

export const setPageLayout = (book: Workbook, id: string, layout: LapLayout): Workbook => ({
  pages: book.pages.map((page) => (page.id === id ? { ...page, layout } : page)),
})

export const resetPage = (book: Workbook, id: string): Workbook => setPageLayout(book, id, sprintLayout(id))

/** Adds a page at the end, named "Page 6" and so on, starting as Sprint's Driving page; its id comes back to show it. */
export function addPage(book: Workbook): { book: Workbook; id: string } {
  let number = book.pages.length + 1
  while (book.pages.some((page) => page.id === `page-${number}` || page.name === `Page ${number}`)) number++
  const id = `page-${number}`
  return { book: { pages: [...book.pages, { id, name: `Page ${number}`, layout: DEFAULT_LAP_LAYOUT }] }, id }
}

/** Takes a page the driver added off the workbook; Sprint's own pages stay. */
export const removePage = (book: Workbook, id: string): Workbook => (isSprintPage(id) ? book : { pages: book.pages.filter((page) => page.id !== id) })

/** The page `step` places along from `id`, wrapping round; Next and Previous page. */
export function pageAlong(book: Workbook, id: string, step: 1 | -1): string {
  const at = book.pages.findIndex((page) => page.id === id)
  const count = book.pages.length
  return book.pages[(((at < 0 ? 0 : at) + step) % count + count) % count]?.id ?? id
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/**
 * A workbook as storage holds it, or Sprint's when it holds nothing usable. Sprint's pages are
 * always there, in their order, with what the driver made of them; added pages follow. `older` is
 * a lap layout stored before the workbook (one page for every lap), kept as the Driving page.
 */
export function parseWorkbook(value: unknown, older: unknown = null): Workbook {
  const stored = isRecord(value) && Array.isArray(value.pages) ? value.pages.filter(isRecord) : []
  const storedPage = (id: string) => stored.find((page) => page.id === id)
  const sprint = SPRINT_PAGES.map((page): WorkbookPage => {
    const found = storedPage(page.id)
    const layout = found ? parseLapLayout(found.layout, page.layout) : page.id === 'driving' && older !== null ? parseLapLayout(older, page.layout) : page.layout
    return { ...page, layout }
  })
  const ids = new Set(sprint.map((page) => page.id))
  const added = stored.flatMap((page): WorkbookPage[] => {
    if (typeof page.id !== 'string' || page.id.length === 0 || ids.has(page.id)) return []
    ids.add(page.id)
    const name = typeof page.name === 'string' && page.name.trim().length > 0 ? page.name.trim() : 'Page'
    return [{ id: page.id, name, layout: parseLapLayout(page.layout, DEFAULT_LAP_LAYOUT) }]
  })
  return { pages: [...sprint, ...added] }
}

/** The workbook as storage keeps it: each layout with the channels it knew about (`storedLapLayout`). */
export const storedWorkbook = (book: Workbook) => ({ pages: book.pages.map((page) => ({ ...page, layout: storedLapLayout(page.layout) })) })
