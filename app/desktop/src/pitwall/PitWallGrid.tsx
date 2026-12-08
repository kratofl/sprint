import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ExternalLink, Plus, Undo2 } from 'lucide-react'
import { bridge } from '../bridge'
import { addTile, canPlace, draggedTo, GRID_COLS, GRID_ROWS, moveTile, removeTile, resizedTo, resizeTile, stackOnto } from './layoutOps'
import type { PitWallLayout, PitWallPage, PitWallTile } from './pitWallData'
import { KIND_LABEL, TileResize, TileTools, type ArrangeTools, type TileData } from './tileFrame'
import { PitWallSlot } from './PitWallSlot'
import { StackInspector, TileTray } from './EditPanels'

/** The grid's padding and gap (PitWall.css `.pw-grid`), to turn a drag in pixels into cells. */
const GRID_PAD = 0
const GRID_GAP = 0

type Drag = { tileId: string; mode: 'move' | 'resize'; startX: number; startY: number; stepX: number; stepY: number; dx: number; dy: number; overId: string | null }

const placed = (rect: { x: number; y: number; w: number; h: number }): CSSProperties => ({
  gridColumn: `${rect.x + 1} / span ${rect.w}`,
  gridRow: `${rect.y + 1} / span ${rect.h}`,
})

/**
 * A page's tiles on the 12 × 8 grid, always arrangeable: each tile's handle drags it (dropped on
 * another tile it joins that tile's stack), its corner resizes it, × removes it and its settings
 * button opens the inspector beside the page (Escape closes it). Arrow keys move a focused tile,
 * Shift+arrows resize it, Delete removes it. The cells show only while a drag is on. The tray
 * (`tray`) adds tiles. A tile in its own window leaves a placeholder.
 */
export function PitWallGrid({
  layout,
  page,
  data,
  tray,
  onChange,
  onPopOut,
  onPutBack,
  onTray,
}: {
  layout: PitWallLayout
  page: PitWallPage
  data: TileData
  /** Whether the tray of tiles to add shows (the page menu's Add tiles). */
  tray: boolean
  /** A layout edit; `refusal` says why when the edit is not allowed (`next` null). Returns whether it applied. */
  onChange: (next: PitWallLayout | null, refusal: string) => boolean
  onPopOut: (tileId: string) => void
  onPutBack: (tileId: string) => void
  /** Shows or hides the tray; null where there is no tray (a page's own window). */
  onTray: ((open: boolean) => void) | null
}) {
  const grid = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [inspecting, setInspecting] = useState<string | null>(null)
  const inspectedTile = page.tiles.find((tile) => tile.id === inspecting) ?? null

  // Escape closes the inspector from anywhere in the window.
  useEffect(() => {
    if (!inspectedTile) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setInspecting(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspectedTile])

  const startDrag = (tile: PitWallTile, mode: Drag['mode'], event: ReactPointerEvent<HTMLElement>) => {
    const box = grid.current?.getBoundingClientRect()
    if (!box || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const cellX = (box.width - GRID_PAD * 2 - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS
    const cellY = (box.height - GRID_PAD * 2 - GRID_GAP * (GRID_ROWS - 1)) / GRID_ROWS
    setDrag({ tileId: tile.id, mode, startX: event.clientX, startY: event.clientY, stepX: cellX + GRID_GAP, stepY: cellY + GRID_GAP, dx: 0, dy: 0, overId: null })
  }

  // While a drag is on, the window follows the pointer; the drop applies the edit.
  useEffect(() => {
    if (!drag) return
    const onMove = (event: PointerEvent) => {
      // The tile under the pointer, looking past the dragged one (it may be painted on top).
      const over =
        document
          .elementsFromPoint(event.clientX, event.clientY)
          .map((element) => element.closest<HTMLElement>('[data-tile-id]')?.dataset.tileId ?? null)
          .find((id) => id !== null && id !== drag.tileId) ?? null
      setDrag((current) =>
        current && {
          ...current,
          dx: Math.round((event.clientX - current.startX) / current.stepX),
          dy: Math.round((event.clientY - current.startY) / current.stepY),
          overId: current.mode === 'move' && over !== current.tileId ? over : null,
        },
      )
    }
    const onUp = () => {
      setDrag(null)
      const tile = page.tiles.find((candidate) => candidate.id === drag.tileId)
      if (!tile) return
      if (drag.mode === 'resize') {
        const size = resizedTo(tile, drag.dx, drag.dy)
        if (size.w !== tile.w || size.h !== tile.h) onChange(resizeTile(layout, page.id, tile.id, size.w, size.h), 'It would cover another tile.')
        return
      }
      if (drag.overId) {
        onChange(stackOnto(layout, page.id, tile.id, drag.overId), 'That stack already has these tiles, or would pass six layers.')
        return
      }
      const to = draggedTo(tile, drag.dx, drag.dy)
      if (to.x !== tile.x || to.y !== tile.y) onChange(moveTile(layout, page.id, tile.id, to.x, to.y), 'It would cover another tile. Drop it on a tile to stack them.')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, { once: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [drag, layout, page, onChange])

  const onTileKey = (tile: PitWallTile, event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const delta = step[event.key]
    if (delta) {
      event.preventDefault()
      if (event.shiftKey) onChange(resizeTile(layout, page.id, tile.id, tile.w + delta[0], tile.h + delta[1]), 'It would cover another tile or leave the grid.')
      else onChange(moveTile(layout, page.id, tile.id, tile.x + delta[0], tile.y + delta[1]), 'It would cover another tile or leave the grid.')
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onChange(removeTile(layout, page.id, tile.id), 'That tile is already gone.')
    }
  }

  const preview = (tile: PitWallTile): { rect: PitWallTile; valid: boolean } | null => {
    if (!drag || drag.tileId !== tile.id || drag.overId) return null
    const rect = drag.mode === 'move' ? { ...tile, ...draggedTo(tile, drag.dx, drag.dy) } : { ...tile, ...resizedTo(tile, drag.dx, drag.dy) }
    return { rect, valid: canPlace(page, rect, [tile.id]) }
  }

  const toolsFor = (tile: PitWallTile): ArrangeTools => ({
    onGrip: (event) => startDrag(tile, 'move', event),
    onResize: (event) => startDrag(tile, 'resize', event),
    onRemove: () => onChange(removeTile(layout, page.id, tile.id), 'That tile is already gone.'),
    onSettings: () => setInspecting(inspecting === tile.id ? null : tile.id),
  })

  return (
    <div className={drag ? 'pw-body arranging' : 'pw-body'}>
      <div className="pw-grid-wrap">
        <div ref={grid} className="pw-grid">
          {drag &&
            Array.from({ length: GRID_COLS * GRID_ROWS }, (_, index) => (
              <span key={index} className="pw-cell" style={placed({ x: index % GRID_COLS, y: Math.floor(index / GRID_COLS), w: 1, h: 1 })} aria-hidden="true" />
            ))}
          {page.tiles.map((tile) => {
            const moving = preview(tile)
            const name = tile.layers.map((kind) => KIND_LABEL[kind]).join(' · ')
            const classes = [
              'pw-tile',
              tile.id === inspecting ? 'inspecting' : '',
              drag?.overId === tile.id ? 'drop-target' : '',
              drag?.tileId === tile.id ? 'dragging' : '',
              moving && !moving.valid ? 'invalid' : '',
            ]
            return (
              <section
                key={tile.id}
                data-tile-id={tile.id}
                className={classes.filter(Boolean).join(' ')}
                style={placed(moving?.rect ?? tile)}
                tabIndex={0}
                aria-label={tile.layers.map((kind) => KIND_LABEL[kind]).join(', ')}
                onKeyDown={(event) => onTileKey(tile, event)}
              >
                {tile.detached ? (
                  <>
                    <div className="pw-away">
                      <b>{name}</b>
                      <span className="muted">In its own window</span>
                      <span className="pw-away-actions">
                        <button type="button" className="icon-button" aria-label="Bring to front" title="Bring to front" onClick={() => void bridge.openPitWall({ kind: 'tile', id: tile.id })}>
                          <ExternalLink size={16} />
                        </button>
                        <button type="button" className="icon-button" aria-label="Put back here" title="Put back here" onClick={() => onPutBack(tile.id)}>
                          <Undo2 size={16} />
                        </button>
                      </span>
                    </div>
                    <TileTools title={name} tools={toolsFor(tile)} floating />
                    <TileResize onResize={toolsFor(tile).onResize} />
                  </>
                ) : (
                  <PitWallSlot tile={tile} data={data} tools={toolsFor(tile)} onPopOut={() => onPopOut(tile.id)} />
                )}
              </section>
            )
          })}
          {page.tiles.length === 0 && (
            <div className="empty-state pw-page-empty">
              <h2>This page is empty</h2>
              {onTray ? (
                <>
                  <p>Add tiles to it, then drag them by their handle and resize them from their corner.</p>
                  {!tray && (
                    <button type="button" className="button" onClick={() => onTray(true)}>
                      <Plus /> Add tiles
                    </button>
                  )}
                </>
              ) : (
                <p>Add tiles to it from its tab's ⋯ menu on the pit wall.</p>
              )}
            </div>
          )}
        </div>
        {tray && onTray && <TileTray page={page} onClose={() => onTray(false)} onAdd={(kind) => onChange(addTile(layout, page.id, kind, crypto.randomUUID()), 'There is no room left on this page.')} />}
      </div>
      {inspectedTile && (
        <StackInspector
          key={inspectedTile.id}
          layout={layout}
          pageId={page.id}
          tile={inspectedTile}
          onChange={onChange}
          onClose={() => setInspecting(null)}
        />
      )}
    </div>
  )
}
