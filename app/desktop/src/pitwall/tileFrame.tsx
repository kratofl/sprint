import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, GripVertical, Layers, Pause, Settings2, X } from 'lucide-react'
import type { LinkHealth, LinkRadio, LinkSample, SprintCommand } from '../bridge'
import { KIND_LABEL, type PitWall, type PitWallLayout, type TileKind } from './pitWallData'
import type { StackView } from './stack'

/** What the Radio and Windows tiles act with: the host's commands and the layout's windows. */
export type WallActions = {
  send: (command: SprintCommand) => Promise<void>
  layout: PitWallLayout
  /** Puts a page or a tile in its own window (`out`), or back on the wall. */
  place: (target: { kind: 'page' | 'tile'; id: string }, out: boolean) => void
}

/**
 * What every tile renders from: the driver's board (null until one arrives), the link's newest
 * sample and health, the engineer's radio, and what the Radio and Windows tiles act with.
 */
export type TileData = {
  pitWall: PitWall | null
  latest: LinkSample | null
  health: LinkHealth | null
  radio: Extract<LinkRadio, { side: 'Engineer' }> | null
  actions: WallActions | null
}

/** A tile's name in the stack inspector, the tray and a stack's "next" hint (kept with the data, for the pure modules). */
export { KIND_LABEL }

/** A stack's header controls: which layer shows, its countdown, and the dots and arrows to pick one. */
export type StackHead = { layers: readonly TileKind[]; view: StackView; onPick: (index: number) => void; onStep: (delta: -1 | 1) => void }

/**
 * The tools to arrange a tile on the page: a handle to drag it, its settings, × to remove it and
 * a corner to resize it. Always there, shown while the pointer is over the tile or focus is in it.
 */
export type ArrangeTools = {
  onGrip: (event: ReactPointerEvent<HTMLElement>) => void
  onResize: (event: ReactPointerEvent<HTMLElement>) => void
  onRemove: () => void
  /** Opens the tile's settings beside the page. */
  onSettings: () => void
}

/** What the slot hands the tile it shows; the tile adds its own title, header extra and body. */
export type FrameProps = {
  stack: StackHead | null
  /** ↗: the tile in its own window; null where it already is. */
  onPopOut: (() => void) | null
  /** Null where the tile cannot be arranged (its own window). */
  tools: ArrangeTools | null
}

/**
 * A tile's chrome: the header (a stack's layers icon, the title, the tile's own extra, a stack's
 * dots, ↗ and the arrange tools) over the body, and the resize corner. `bare` drops the header
 * (the session strip); its tools then float over the tile's top right.
 */
export function TileFrame({
  frame,
  title,
  extra,
  bare = false,
  bodyClass,
  children,
}: {
  frame: FrameProps
  title: string
  extra?: ReactNode
  bare?: boolean
  bodyClass?: string
  /** Empty while there is no board: the wall says so once, above the tiles. */
  children?: ReactNode
}) {
  const { stack, onPopOut, tools } = frame
  const showHeader = !bare || stack !== null
  return (
    <>
      {showHeader && (
        <header className="pw-tile-head">
          {stack && (
            <span className="pw-stack-icon" title={`A stack of ${stack.layers.length}`} aria-hidden="true">
              <Layers size={12} />
            </span>
          )}
          <h2 className="pw-tile-title">{title}</h2>
          {extra && <span className="pw-tile-extra">{extra}</span>}
          {stack && <StackControls stack={stack} />}
          {tools && <TileTools title={title} tools={tools} floating={false} />}
          {onPopOut && (
            <button type="button" className="pw-tile-tool" aria-label={`Open ${title} in its own window`} title="Open in its own window" onClick={onPopOut}>
              <ExternalLink size={13} />
            </button>
          )}
        </header>
      )}
      <div className={bodyClass ? `pw-tile-body ${bodyClass}` : 'pw-tile-body'}>{children}</div>
      {tools && !showHeader && <TileTools title={title} tools={tools} floating />}
      {tools && <TileResize onResize={tools.onResize} />}
    </>
  )
}

/** A tile's arrange tools: drag handle, settings and remove; `floating` over a tile without a header. */
export function TileTools({ title, tools, floating }: { title: string; tools: Omit<ArrangeTools, 'onResize'>; floating: boolean }) {
  return (
    <span className={floating ? 'pw-tile-tools floating' : 'pw-tile-tools'}>
      <button type="button" className="pw-tile-tool grip" aria-label={`Move ${title}`} title="Drag to move" onPointerDown={tools.onGrip}>
        <GripVertical size={14} />
      </button>
      <button type="button" className="pw-tile-tool" aria-label={`${title} settings`} title="Settings" onClick={tools.onSettings}>
        <Settings2 size={13} />
      </button>
      <button type="button" className="pw-tile-tool" aria-label={`Remove ${title}`} title="Remove" onClick={tools.onRemove}>
        <X size={13} />
      </button>
    </span>
  )
}

/** The corner a tile is resized from. */
export function TileResize({ onResize }: { onResize: ArrangeTools['onResize'] }) {
  return <span className="pw-tile-resize" aria-hidden="true" onPointerDown={onResize} />
}

function StackControls({ stack }: { stack: StackHead }) {
  const { layers, view } = stack
  const next = layers[(view.index + 1) % layers.length]
  return (
    <span className="pw-stack">
      {view.paused ? (
        <span className="pw-stack-hint">
          <Pause size={10} /> Paused
        </span>
      ) : (
        view.secondsToNext !== null && (
          <span className="pw-stack-hint tabular">
            {KIND_LABEL[next]} in {view.secondsToNext} s
          </span>
        )
      )}
      <button type="button" className="pw-stack-nav" aria-label="Previous layer" title="Previous layer" onClick={() => stack.onStep(-1)}>
        <ChevronLeft size={12} />
      </button>
      <span className="pw-stack-dots" role="radiogroup" aria-label="Layers">
        {layers.map((kind, index) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={index === view.index}
            aria-label={KIND_LABEL[kind]}
            title={KIND_LABEL[kind]}
            className="pw-stack-dot"
            onClick={() => stack.onPick(index)}
          />
        ))}
      </span>
      <button type="button" className="pw-stack-nav" aria-label="Next layer" title="Next layer" onClick={() => stack.onStep(1)}>
        <ChevronRight size={12} />
      </button>
    </span>
  )
}

/** A tile with nothing to show yet: what is missing, and when it comes. */
export function TileEmpty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-state compact">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  )
}

