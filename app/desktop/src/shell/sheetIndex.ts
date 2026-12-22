import { useCallback, useEffect, useRef, useState } from 'react'

/** A section of a one-sheet page and where its top sits, in px below the top of the scrolled view. */
export type SectionTop = { id: string; top: number }

/** How far below the view's top a section's heading may sit and still count as the one being read. */
const READING_LINE = 64

/**
 * The section being read: the last whose top has reached the reading line, else the first. At the
 * foot of the sheet the last section is, even when it is too short to reach the line.
 */
export const sectionInView = (sections: readonly SectionTop[], atBottom: boolean): string | undefined => {
  if (sections.length === 0) return undefined
  if (atBottom) return sections[sections.length - 1].id
  let current = sections[0].id
  for (const section of sections) {
    if (section.top > READING_LINE) break
    current = section.id
  }
  return current
}

/**
 * The index of a one-sheet page (Settings, Help, a setup): its sidebar marks the section in view as the
 * content scrolls and jumps to one on a click. `sheetRef` goes on the element holding the sections,
 * each marked `data-section="<id>"`; the scrolling element is the column around it (a property
 * split's main column, else the content panel). A
 * section hidden by a search (`display: none`) is skipped. A jump keeps its section marked until
 * the driver scrolls on, so a short section at the foot stays the one picked; it says false while
 * the sheet is not there yet to jump in.
 */
export function useSheetIndex(): { current: string | undefined; sheetRef: (element: HTMLElement | null) => void; jump: (id: string) => boolean } {
  const [sheet, setSheet] = useState<HTMLElement | null>(null)
  const [current, setCurrent] = useState<string | undefined>(undefined)
  const pinned = useRef<{ id: string; scrollTop: number } | null>(null)

  useEffect(() => {
    const scroller = sheet?.closest<HTMLElement>('.property-split-main, .content')
    if (!sheet || !scroller) return
    const update = () => {
      const pin = pinned.current
      if (pin && Math.abs(scroller.scrollTop - pin.scrollTop) < 2) return
      pinned.current = null
      const viewTop = scroller.getBoundingClientRect().top
      const sections = [...sheet.querySelectorAll<HTMLElement>('[data-section]')]
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ id: element.dataset.section ?? '', top: element.getBoundingClientRect().top - viewTop }))
      const atBottom = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      setCurrent(sectionInView(sections, atBottom))
    }
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    // A search hiding sections, or a section growing, moves the others.
    const observer = new ResizeObserver(update)
    observer.observe(sheet)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [sheet])

  const jump = useCallback(
    (id: string) => {
      const target = sheet?.querySelector<HTMLElement>(`[data-section="${id}"]`)
      const scroller = sheet?.closest<HTMLElement>('.property-split-main, .content')
      if (!target || !scroller) return false
      target.scrollIntoView({ block: 'start' })
      pinned.current = { id, scrollTop: scroller.scrollTop }
      setCurrent(id)
      return true
    },
    [sheet],
  )

  return { current, sheetRef: setSheet, jump }
}
