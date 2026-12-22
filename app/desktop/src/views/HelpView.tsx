import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, ChevronRight, Copy, ExternalLink, Gamepad2, Keyboard, ListChecks, Plus, RefreshCw, ScrollText } from 'lucide-react'
import { bridge, type AppView, type SprintCommand } from '../bridge'
import { Explorer, ExplorerRow } from '../shell/Explorer'
import { PageHeader } from '../shell/PageHeader'
import { SearchField } from '../shell/SearchField'
import { SkeletonListCard, SkeletonPage, SkeletonRows } from '../shell/Skeleton'
import type { RuntimeState } from '../shell/runtime'
import { Status } from '../shell/Status'
import type { StatusTone } from '../shell/Status'
import type { NavigationTarget } from '../shell/ViewRouter'
import { primaryNav, viewLabel } from '../shell/nav'
import { useSheetIndex } from '../shell/sheetIndex'
import { TELEMETRY_STATUS_TONE } from '../shell/telemetry'
import { shortcutLabel, type ShownShortcut } from '../shell/shortcuts'
import { platform } from '../platform'
import { DeviceImage } from './DeviceImage'
import { LOG_LEVELS, checksToLook, errorsText, isLogLevelName, parseDiagnosticsInfo, parseLogEntries, parseScreenStatus, screenHint } from './HelpDiagnostics'
import type { LogEntry, LogLevelName } from './HelpDiagnostics'
import { homeDevices, homeGame, type HomeDevice, type HomeGame } from './HomeDomain'
import { parseUpdatesInfo } from './SettingsUpdates'
import './HelpView.css'

// Log volume can be large; the store already caps retention, but the viewer also caps how many
// rows it renders (newest first) and scrolls the rest rather than growing the page unbounded.
const LOG_DISPLAY_LIMIT = 200

const formatLogTime = (value: string): string => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString()
}

type LogsState = { phase: 'loading' } | { phase: 'loaded'; entries: LogEntry[] } | { phase: 'failed' }

const LOG_LEVEL_TONE: Record<LogLevelName, StatusTone> = {
  Debug: 'neutral',
  Info: 'info',
  Warn: 'warning',
  Error: 'danger',
  Fatal: 'danger',
}

const channelLabel = (channel: string): string => (channel === 'pre-release' ? 'Pre-release' : channel === 'stable' ? 'Stable' : channel)

/** Where the driver guide lives: the repository's `docs/drivers/`, opened in the browser. */
const DRIVER_GUIDE_URL = 'https://github.com/kratofl/sprint/blob/main/docs/drivers/README.md'

/**
 * Help & diagnostics, for when something is wrong, as one sheet like Settings: the Checks first —
 * the game link, then every wheel and screen by name and picture, each problem with what to do
 * about it — then the logs as flat rows (with the build and the log folder under them), then the
 * keyboard shortcuts. The explorer is its index, each entry saying when something needs a look,
 * with the driver guide at its foot. Updates live in Settings only; the page has no primary button.
 */
export function HelpView({
  runtime,
  send,
  section,
  onNavigate,
  onOpenItem,
}: {
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  /** A section to show on arrival (Help › Keyboard shortcuts), handed over for one render like every `focus`. */
  section?: 'shortcuts'
  onNavigate: (view: AppView) => void
  onOpenItem: (target: NavigationTarget) => void
}) {
  const diagnosticsInfo = runtime.kind === 'ready' ? parseDiagnosticsInfo(runtime.sprint) : null

  // Changing the level both re-scopes this viewer and persists the host's own capture level, so
  // entries below it are not discarded before they are asked for.
  const [levelFilter, setLevelFilter] = useState<LogLevelName | null>(null)
  const [textFilter, setTextFilter] = useState('')
  const [debouncedText, setDebouncedText] = useState('')
  const [logsState, setLogsState] = useState<LogsState>({ phase: 'loading' })
  const requestId = useRef(0)
  const effectiveLevel = levelFilter ?? diagnosticsInfo?.logLevel ?? 'Info'

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedText(textFilter.trim()), 300)
    return () => clearTimeout(timer)
  }, [textFilter])

  const fetchLogs = useCallback(async (level: LogLevelName, text: string) => {
    const id = ++requestId.current
    setLogsState({ phase: 'loading' })
    try {
      const raw = await bridge.diagnosticsLogs(level, text)
      if (id !== requestId.current) return
      setLogsState({ phase: 'loaded', entries: parseLogEntries(raw) })
    } catch {
      if (id !== requestId.current) return
      setLogsState({ phase: 'failed' })
    }
  }, [])

  useEffect(() => {
    void fetchLogs(effectiveLevel, debouncedText)
  }, [effectiveLevel, debouncedText, fetchLogs])

  const refreshLogs = () => void fetchLogs(effectiveLevel, debouncedText)

  const index = useSheetIndex()
  // The section asked for waits until the sheet is there to jump in (not while it loads).
  const [jumpTo, setJumpTo] = useState<string | null>(section ?? null)
  useEffect(() => {
    if (section) setJumpTo(section)
  }, [section])
  const { jump } = index
  useEffect(() => {
    if (jumpTo !== null && jump(jumpTo)) setJumpTo(null)
  }, [jumpTo, jump])

  if (runtime.kind === 'loading') {
    return (
      <SkeletonPage className="sheet help">
        <PageHeader title={viewLabel('Help')} />
        <SkeletonListCard rows={3} mark columns={1} />
        <SkeletonListCard rows={4} columns={2} offset={3} />
        <HelpExplorer current={undefined} checks={null} errors={null} onJump={index.jump} />
      </SkeletonPage>
    )
  }

  const { sprint } = runtime
  const updatesInfo = parseUpdatesInfo(sprint)
  const build = updatesInfo ? `Sprint ${updatesInfo.version} · ${channelLabel(updatesInfo.channel)}` : 'Sprint'
  const game = homeGame(sprint.telemetry)
  const devices = homeDevices(sprint).map((entry) => ({
    entry,
    hint: entry.connected ? null : screenHint(parseScreenStatus(sprint.screens.find((screen) => screen.deviceId === entry.device.id))),
  }))
  const toLook = checksToLook(game.tone, devices.map((device) => device.hint))

  return (
    <div ref={index.sheetRef} className="sheet help">
      <PageHeader title={viewLabel('Help')} />

      <Checks game={game} devices={devices} onOpenDevice={(deviceId) => onOpenItem({ view: 'Devices', deviceId })} onAddDevice={() => onNavigate('Devices')} />

      <section data-section="logs" className="sheet-section" aria-labelledby="help-logs-title">
        <div className="sheet-section-head">
          <h2 id="help-logs-title" className="sheet-section-title">
            Logs
          </h2>
          <select
            aria-label="Log level"
            value={effectiveLevel}
            onChange={(event) => {
              const next = event.target.value
              if (!isLogLevelName(next)) return
              setLevelFilter(next)
              void send({ type: 'diagnostics.setLogLevel', level: next })
            }}
          >
            {LOG_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level === 'Fatal' ? 'Fatal only' : `${level} and above`}
              </option>
            ))}
          </select>
          <SearchField className="help-log-search" placeholder="Filter" label="Filter log text" value={textFilter} onChange={setTextFilter} />
          <button type="button" className="icon-button" onClick={refreshLogs} disabled={logsState.phase === 'loading'} aria-label="Refresh logs" title="Refresh logs">
            <RefreshCw size={14} />
          </button>
        </div>

        <LogList state={logsState} onRetry={refreshLogs} />

        <div className="help-log-foot">
          <span className="help-log-build">
            {build}
            {diagnosticsInfo && (
              <>
                {' · '}
                <span className="mono">{diagnosticsInfo.directory}</span>
              </>
            )}
          </span>
          {diagnosticsInfo && <CopyPathButton path={diagnosticsInfo.directory} />}
        </div>
      </section>

      <Shortcuts />

      <HelpExplorer
        current={index.current}
        checks={toLook > 0 ? `${toLook} to look at` : null}
        errors={logsState.phase === 'loaded' ? errorsText(logsState.entries) : null}
        onJump={index.jump}
      />
    </div>
  )
}

/** The explorer: the sheet's index, each entry saying when something there needs a look, and the driver guide at its foot. */
function HelpExplorer({ current, checks, errors, onJump }: { current: string | undefined; checks: string | null; errors: string | null; onJump: (section: string) => void }) {
  return (
    <Explorer label={viewLabel('Help')}>
      <ExplorerRow
        lead={<ListChecks aria-hidden="true" />}
        title="Checks"
        meta={
          checks ? (
            <Status tone="neutral" quiet>
              {checks}
            </Status>
          ) : undefined
        }
        selected={current === 'checks'}
        onClick={() => onJump('checks')}
      />
      <ExplorerRow lead={<ScrollText aria-hidden="true" />} title="Logs" meta={errors ?? undefined} selected={current === 'logs'} onClick={() => onJump('logs')} />
      <ExplorerRow lead={<Keyboard aria-hidden="true" />} title="Keyboard shortcuts" selected={current === 'shortcuts'} onClick={() => onJump('shortcuts')} />
      <div className="explorer-foot">
        <a className="list-row explorer-row" href={DRIVER_GUIDE_URL} target="_blank" rel="noreferrer">
          <BookOpen aria-hidden="true" />
          <span className="explorer-row-text">
            <span className="explorer-row-title">Driver guide</span>
          </span>
          <ExternalLink size={13} className="help-external" aria-hidden="true" />
        </a>
      </div>
    </Explorer>
  )
}

// ── Checks ───────────────────────────────────────────────────────────────

/** The game link, then each enabled wheel or screen with its fix line (`hint`); anything not right says what to do. */
function Checks({
  game,
  devices,
  onOpenDevice,
  onAddDevice,
}: {
  game: HomeGame
  devices: ReadonlyArray<{ entry: HomeDevice; hint: string | null }>
  onOpenDevice: (deviceId: string) => void
  onAddDevice: () => void
}) {
  return (
    <section data-section="checks" className="sheet-section" aria-labelledby="help-checks-title">
      <h2 id="help-checks-title" className="sheet-section-title">
        Checks
      </h2>
      <div className="card help-checks">
        <CheckRow
          picture={
            <span className="help-check-picture" aria-hidden="true">
              <Gamepad2 strokeWidth={1.5} />
            </span>
          }
          name={game.name}
          tone={TELEMETRY_STATUS_TONE[game.tone]}
          status={game.tone === 'live' && game.detail ? `${game.statusLabel} · ${game.detail}` : game.statusLabel}
          detail={game.tone === 'live' ? null : game.detail}
        />
        {devices.map(({ entry, hint }) => (
          <CheckRow
            key={entry.device.id}
            picture={<DeviceImage image={entry.image} dim={!entry.connected} className="help-check-picture" />}
            name={entry.device.name}
            tone={entry.status.tone}
            status={entry.status.label}
            detail={hint ?? (entry.dashName ? `Showing ${entry.dashName}` : null)}
            action={
              hint ? (
                <button type="button" className="icon-button" aria-label="Open device" title="Open device" onClick={() => onOpenDevice(entry.device.id)}>
                  <ChevronRight size={16} />
                </button>
              ) : null
            }
          />
        ))}
        {devices.length === 0 && (
          <CheckRow
            picture={
              <span className="help-check-picture" aria-hidden="true">
                <Plus strokeWidth={1.5} />
              </span>
            }
            name="No wheel or screen"
            tone="neutral"
            status="None added"
            detail="Add one to show a dash on it while you drive."
            action={
              <button type="button" className="button subtle" onClick={onAddDevice}>
                Add device
              </button>
            }
          />
        )}
      </div>
    </section>
  )
}

function CheckRow({
  picture,
  name,
  tone,
  status,
  detail,
  action = null,
}: {
  picture: ReactNode
  name: string
  tone: StatusTone
  status: string
  detail: string | null
  action?: ReactNode
}) {
  return (
    <div className="help-check">
      {picture}
      <span className="help-check-text">
        <span className="help-check-name">{name}</span>
        {detail && <span className="help-check-detail">{detail}</span>}
      </span>
      <span className="help-check-status">
        <Status tone={tone} quiet>
          {status}
        </Status>
        {action}
      </span>
    </div>
  )
}

// ── Logs ─────────────────────────────────────────────────────────────────

/** The lines as flat rows, newest first: time, level, the line (and its exception under it). */
function LogList({ state, onRetry }: { state: LogsState; onRetry: () => void }) {
  switch (state.phase) {
    case 'loading':
      return (
        <div className="skeleton-list-body">
          <SkeletonRows count={4} columns={2} />
        </div>
      )
    case 'failed':
      return (
        <div className="infobar error" role="alert">
          <span className="infobar-icon" aria-hidden="true">
            !
          </span>
          <strong className="infobar-title">Couldn’t load log entries</strong>
          <span className="infobar-message">The native host did not answer.</span>
          <button type="button" className="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      )
    case 'loaded': {
      const newestFirst = [...state.entries].reverse()
      const visible = newestFirst.slice(0, LOG_DISPLAY_LIMIT)
      if (visible.length === 0) return <p className="help-log-note">No log entries match.</p>
      return (
        <>
          <ul className="list-rows help-log-list">
            {visible.map((entry, index) => (
              <li key={`${entry.timestamp}-${index}`} className="list-row static help-log-entry" title={new Date(entry.timestamp).toLocaleString()}>
                <span className="help-secondary tabular">{formatLogTime(entry.timestamp)}</span>
                <Status tone={LOG_LEVEL_TONE[entry.level]}>{entry.level}</Status>
                <span className="help-log-message">{entry.message}</span>
                {entry.exception && <span className="help-log-exception mono">{entry.exception}</span>}
              </li>
            ))}
          </ul>
          {newestFirst.length > visible.length && (
            <p className="help-log-note">
              The newest {LOG_DISPLAY_LIMIT} of {newestFirst.length} entries.
            </p>
          )}
        </>
      )
    }
  }
}

/** Copies the log folder's path; the tick confirms for two seconds. */
function CopyPathButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <button
      type="button"
      className="icon-button"
      aria-label={copied ? 'Copied' : 'Copy path'}
      title={copied ? 'Copied' : 'Copy path'}
      onClick={() => {
        void navigator.clipboard.writeText(path).then(() => setCopied(true))
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </button>
  )
}

// ── Shortcuts ────────────────────────────────────────────────────────────

/** One row: what it does, and its keys (either of them, when there are two). */
type ShortcutRow = { action: string; keys: readonly string[] }

const label = (shortcut: ShownShortcut): string => shortcutLabel(platform, shortcut)

/** Every key the shell binds (shell/shortcuts.ts), by where it works. */
const SHORTCUTS: ReadonlyArray<{ title: string; rows: readonly ShortcutRow[] }> = [
  {
    title: 'Anywhere',
    rows: [
      { action: 'Search pages and actions', keys: [label({ kind: 'palette' })] },
      { action: 'The menus', keys: [platform === 'mac' ? 'Option' : 'Alt', label({ kind: 'menuBar' })] },
      { action: 'Close, then up a level', keys: [label({ kind: 'back', key: 'escape' }), label({ kind: 'back', key: 'arrow' })] },
      { action: 'Find in the page’s list', keys: [label({ kind: 'find' })] },
      { action: 'Settings', keys: [label({ kind: 'settings' })] },
      { action: 'Keyboard shortcuts', keys: [label({ kind: 'shortcuts' })] },
      { action: 'Full screen', keys: [label({ kind: 'fullScreen' })] },
      // ⌘H hides the app on macOS, so the HUD has no key there.
      ...(platform === 'mac' ? [] : [{ action: 'Start or stop the HUD while driving', keys: [label({ kind: 'hud' })] }]),
    ],
  },
  {
    title: 'Go to',
    rows: [
      ...primaryNav.map((item, index) => ({ action: item.label, keys: [label({ kind: 'goTo', index })] })),
      { action: 'An area, in the rail’s order', keys: [`${label({ kind: 'navigate', index: 0 })} … ${label({ kind: 'navigate', index: primaryNav.length - 1 })}`] },
    ],
  },
  {
    title: 'Lists',
    rows: [
      { action: 'The next row', keys: [label({ kind: 'listStep', step: 1 }), 'J'] },
      { action: 'The row before', keys: [label({ kind: 'listStep', step: -1 }), 'K'] },
      { action: 'Open the row', keys: [label({ kind: 'listOpen' })] },
      { action: 'Pick the row the keyboard is on', keys: ['Space'] },
      { action: 'Fold or unfold its group', keys: [label({ kind: 'listFold' })] },
      { action: 'Filter', keys: [label({ kind: 'filter' })] },
      { action: 'Display', keys: [label({ kind: 'display' })] },
    ],
  },
  {
    title: 'A lap',
    rows: [
      { action: 'The lap before, the lap after', keys: [label({ kind: 'lapStep', step: 'before' }), label({ kind: 'lapStep', step: 'after' })] },
      { action: 'A page of the lap, in its order', keys: [`${label({ kind: 'pageTab', index: 0 })} … ${label({ kind: 'pageTab', index: 8 })}`] },
      { action: 'Add a lap to compare', keys: [label({ kind: 'addLap' })] },
    ],
  },
]

function Shortcuts() {
  return (
    <section data-section="shortcuts" className="sheet-section" aria-labelledby="help-shortcuts-title">
      <h2 id="help-shortcuts-title" className="sheet-section-title">
        Keyboard shortcuts
      </h2>
      {SHORTCUTS.map((group) => (
        <div key={group.title} className="help-shortcut-group">
          <h3 className="help-shortcut-title">{group.title}</h3>
          <dl className="card help-shortcuts">
            {group.rows.map((row) => (
              <div key={row.action} className="help-shortcut">
                <dt>{row.action}</dt>
                <dd className="help-keys">
                  {row.keys.map((key, index) => (
                    <Fragment key={key}>
                      {index > 0 && <span className="help-or">or</span>}
                      <kbd className="kbd">{key}</kbd>
                    </Fragment>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  )
}
