import { useEffect, useRef, useState } from 'react'

/**
 * Files dragged in from Explorer (or Finder), taken by the whole main window: setups open their
 * import review on Setups, a lap file opens on Sessions, whatever page is showing.
 */

/** What a drop asks for, or why it cannot be taken. */
export type DroppedFiles<F> = { kind: 'setups'; files: F[] } | { kind: 'lap'; file: F } | { kind: 'refused'; reason: string }

const hasExtension = (name: string, ...extensions: readonly string[]): boolean => extensions.some((extension) => name.toLowerCase().endsWith(extension))

/** Sorts a drop by its files' names; files Sprint does not know are left out beside ones it does. */
export function sortDrop<F extends { name: string }>(files: readonly F[]): DroppedFiles<F> {
  const setups = files.filter((file) => hasExtension(file.name, '.svm', '.zip'))
  const laps = files.filter((file) => hasExtension(file.name, '.sprintlap', '.csv'))
  const [lap] = laps
  if (lap && setups.length > 0) return { kind: 'refused', reason: 'Drop setups and laps separately.' }
  if (setups.length > 0) return { kind: 'setups', files: setups }
  if (!lap) return { kind: 'refused', reason: 'Sprint takes setups (.svm, .zip) and laps (.sprintlap, .csv).' }
  return laps.length === 1 ? { kind: 'lap', file: lap } : { kind: 'refused', reason: 'Drop one lap file at a time.' }
}

/**
 * Whether files are being dragged over the window, handing them to `onDrop` when let go. A dialog
 * has the window to itself: nothing can be dropped behind it.
 */
export function useFileDrop(enabled: boolean, onDrop: (files: readonly File[]) => void): boolean {
  const [dragging, setDragging] = useState(false)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })
  useEffect(() => {
    if (!enabled) return
    const takes = (event: DragEvent): event is DragEvent & { dataTransfer: DataTransfer } =>
      event.dataTransfer !== null && event.dataTransfer.types.includes('Files') && !document.querySelector('[aria-modal="true"]')
    const onOver = (event: DragEvent) => {
      if (!takes(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setDragging(true)
    }
    // Between two elements it names the next one; none means the drag left the window.
    const onLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false)
    }
    // The page gets no pointer moves during a drag, so one means it ended without a leave or a drop.
    const onMove = () => setDragging(false)
    const onDropped = (event: DragEvent) => {
      setDragging(false)
      if (!takes(event)) return
      event.preventDefault()
      drop.current([...event.dataTransfer.files])
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDropped)
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDropped)
      window.removeEventListener('pointermove', onMove)
      setDragging(false)
    }
  }, [enabled])
  return dragging
}
