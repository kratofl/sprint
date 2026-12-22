import { useId, useState, type ReactNode } from 'react'
import { AppWindow, Check, ChevronLeft, ExternalLink, Eye, LayoutDashboard, Maximize2, Radio, Share2, Unplug } from 'lucide-react'
import { parseCarMarks, type CarMarks } from '../carMarks'
import { bridge, type LinkRadio, type LinkSession, type LiveLink, type SprintCommand } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { PageHeader } from '../shell/PageHeader'
import { PropertyGroup, PropertyPanel, PropertyRow } from '../shell/PropertyPanel'
import { SkeletonBar, SkeletonBox, SkeletonDot } from '../shell/Skeleton'
import { Status } from '../shell/Status'
import { Switch } from '../shell/Switch'
import { setDetached } from '../pitwall/layoutOps'
import { KIND_LABEL, type PitWall, type PitWallLayout } from '../pitwall/pitWallData'
import { deliveryStatus, sentClock } from '../pitwall/radio'
import { carNumber, playerOf } from '../pitwall/timing'
import { CarName, TrackName } from './CarBadges'
import { LinkSetup, PasteField, VersionNotice } from './LinkSetup'
import { linkFacts, linkStatus, radioReach } from './LiveLinkDomain'
import './RaceEngineerView.css'

type Linked = Extract<LiveLink, { phase: 'Connected' | 'Interrupted' }>
type Send = (command: SprintCommand) => Promise<void>

const isLinked = (link: LiveLink): link is Linked => link.phase === 'Connected' || link.phase === 'Interrupted'

/**
 * Race engineer: the live link, with no sidebar (there is only ever one link; the pages belong to
 * the pit wall, its own instrument in its own windows). Not linked, it offers the two ways in
 * (watch a driver, share your driving); while the codes are traded, the steps (LinkSetup). Linked
 * as the engineer: who is driving, then flat rows of the pit wall's pages and what was sent to the
 * driver's wheel, Open the pit wall the primary. Linked as the driver: what you share and what
 * your engineer sent. Linked either way, the property panel holds the link and Disconnect. The
 * host owns every phase; local state is only which way in was picked.
 */
export function RaceEngineerView({ runtime, send }: { runtime: RuntimeState; send: Send }) {
  const link: LiveLink = runtime.kind === 'ready' ? runtime.sprint.link : { phase: 'Off' }
  const layout = runtime.kind === 'ready' ? runtime.sprint.pitWallLayout : null
  const linkMarks = runtime.kind === 'ready' ? runtime.sprint.linkMarks : null
  const status = linkStatus(link)
  const close = () => void send({ type: 'link.close' })

  // Linked, Disconnect sits at the property panel's foot; while setting up, Cancel or Start over here.
  const commands = isLinked(link) ? (
    link.role === 'Engineer' && (
      <button type="button" className="button primary" onClick={() => void bridge.openPitWall()}>
        <Maximize2 /> Open the pit wall
      </button>
    )
  ) : link.phase === 'Off' ? null : (
    <>
      <Status tone={status.tone}>{status.label}</Status>
      <span className="command-spacer" />
      {link.phase === 'Failed' || link.phase === 'Ended' ? (
        <button type="button" className="button primary" onClick={close}>
          Start over
        </button>
      ) : (
        <button type="button" className="button subtle" onClick={close}>
          Cancel
        </button>
      )}
    </>
  )

  return (
    <div className={isLinked(link) ? 'engineer linked' : 'engineer'}>
      <PageHeader title="Race engineer">{commands}</PageHeader>
      {runtime.kind === 'loading' ? (
        <div className="engineer-body">
          <section className="card" aria-busy="true" aria-label="Loading">
            <div className="empty-state engineer-hero">
              <SkeletonDot size="large" />
              <SkeletonBar width="180px" size="title" />
              <SkeletonBar width="420px" />
              <SkeletonBar width="320px" />
              <div className="engineer-hero-actions">
                <SkeletonBox width="112px" height="24px" />
                <SkeletonBox width="132px" height="24px" />
              </div>
            </div>
          </section>
        </div>
      ) : link.phase === 'Off' ? (
        <div className="engineer-body">
          <WaysIn send={send} />
        </div>
      ) : isLinked(link) ? (
        <LinkedBody link={link} linkMarks={linkMarks} layout={layout} send={send} onDisconnect={close} />
      ) : (
        <div className="engineer-body">
          <LinkSetup link={link} send={send} />
        </div>
      )}
    </div>
  )
}

/**
 * Not linked: one card with the two ways in, and the pit wall to arrange before a link (its tiles
 * stay empty until one). Watch a driver turns it into the paste box for their invite.
 */
function WaysIn({ send }: { send: Send }) {
  const [watching, setWatching] = useState(false)
  if (watching) {
    return (
      <section className="card engineer-watch">
        <button type="button" className="button subtle engineer-back" onClick={() => setWatching(false)}>
          <ChevronLeft /> Back
        </button>
        <h2 className="card-title">Watch a driver</h2>
        <p className="engineer-secondary">Paste the invite your driver sent you. You get a reply code to send back.</p>
        <PasteField label="Driver's invite" placeholder="SPRINT-INVITE-…" action="Connect" primary onSubmit={(code) => send({ type: 'link.join', code })} />
      </section>
    )
  }
  return (
    <section className="card">
      <div className="empty-state engineer-hero">
        <Radio size={28} strokeWidth={1.5} />
        <h2>Engineer a driver live</h2>
        <p>Their telemetry comes straight from their PC to yours, no server in between: the pit wall on as many monitors as you like, and Box now or a new target lap on their wheel.</p>
        <div className="engineer-hero-actions">
          <button type="button" className="button primary" onClick={() => setWatching(true)}>
            <Eye /> Watch a driver
          </button>
          <button type="button" className="button" onClick={() => void send({ type: 'link.invite' })}>
            <Share2 /> Share your driving
          </button>
          <button type="button" className="button subtle" onClick={() => void bridge.openPitWall()}>
            <LayoutDashboard /> Arrange the pit wall
          </button>
        </div>
      </div>
    </section>
  )
}

/** Linked: the page's own column (the interruption and version notices, then your side's rows) beside the link's property panel. */
function LinkedBody({
  link,
  linkMarks,
  layout,
  send,
  onDisconnect,
}: {
  link: Linked
  linkMarks: CarMarks | null
  layout: PitWallLayout | null
  send: Send
  onDisconnect: () => void
}) {
  return (
    <div className="property-split">
      <div className="property-split-main engineer-main">
        {link.phase === 'Interrupted' && (
          <div className="infobar warning" role="status">
            <span className="infobar-icon" aria-hidden="true">
              !
            </span>
            <strong className="infobar-title">Connection interrupted</strong>
            <span className="infobar-message">Trying to get it back. The link ends after a minute without contact.</span>
          </div>
        )}
        <VersionNotice role={link.role} peer={link.peer} />
        {link.role === 'Engineer' ? <EngineerRows link={link} marks={linkMarks} layout={layout} send={send} /> : <DriverRows link={link} marks={linkMarks} send={send} />}
      </div>
      <LinkPanel link={link} onDisconnect={onDisconnect} />
    </div>
  )
}

/** The car and track with their marks, the session and, on the engineer's side, the lap, "·" between. */
function SessionAbout({ session, marks, lap }: { session: LinkSession | null; marks: CarMarks | null; lap: string | null }) {
  if (!session) return <p className="engineer-secondary">Not on track</p>
  const shown = marks ?? parseCarMarks(null, session.car)
  const parts: ReactNode[] = [
    session.car && <CarName key="car" marks={shown} />,
    session.track && <TrackName key="track" track={session.track} country={shown.country} />,
    session.sessionType,
    lap,
  ].filter((part) => part !== '' && part !== null)
  return (
    <p className="engineer-secondary engineer-about">
      {parts.flatMap((part, index) => (index === 0 ? [part] : [<span key={`dot-${index}`}>·</span>, part]))}
    </p>
  )
}

/**
 * The engineer's rows: who is driving, the pit wall's pages (their tiles, on the wall or in a
 * window of their own: New window, Bring forward) and what was sent to the driver's wheel.
 */
function EngineerRows({ link, marks, layout, send }: { link: Linked; marks: CarMarks | null; layout: PitWallLayout | null; send: Send }) {
  const player = link.pitWall ? playerOf(link.pitWall.field) : null
  const newWindow = (pageId: string) => {
    const next = layout ? setDetached(layout, { kind: 'page', id: pageId }, true) : null
    if (!next) return
    void send({ type: 'pitwall.saveLayout', layout: next }).then(() => bridge.openPitWall())
  }

  return (
    <>
      <header className="engineer-head">
        <h2 className="engineer-title">{player ? `Watching #${carNumber(player)} · ${player.driver}` : 'Linked to the driver'}</h2>
        <SessionAbout session={link.session} marks={marks} lap={player && `lap ${player.lapsCompleted + 1}`} />
      </header>
      {layout && (
        <section className="flat-rows" aria-label="Pit wall pages">
          <h3 className="group-head">
            Pit wall pages <span className="group-head-count tabular">{layout.pages.length}</span>
          </h3>
          {layout.pages.map((page) => (
            <div key={page.id} className="list-row static engineer-page-row">
              <span className="engineer-row-name">{page.name}</span>
              <span className="muted engineer-ellipsis">{page.tiles.map((tile) => tile.layers.map((kind) => KIND_LABEL[kind]).join(' / ')).join(' · ')}</span>
              <span className="muted">{page.detached ? 'Own window' : 'On the wall'}</span>
              {page.detached ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Bring forward"
                  title="Bring forward"
                  onClick={() => void bridge.openPitWall().then(() => bridge.openPitWall({ kind: 'page', id: page.id }))}
                >
                  <ExternalLink size={16} />
                </button>
              ) : (
                <button type="button" className="icon-button" aria-label="New window" title="New window" onClick={() => newWindow(page.id)}>
                  <AppWindow size={16} />
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {link.radio?.side === 'Engineer' && <SentRows radio={link.radio} />}
    </>
  )
}

/** What the engineer sent the driver's wheel this link, and what became of each. */
function SentRows({ radio }: { radio: Extract<LinkRadio, { side: 'Engineer' }> }) {
  return (
    <section className="flat-rows" aria-label="Sent to the driver">
      <h3 className="group-head">
        Sent to the driver <span className="group-head-count tabular">{radio.sent.length}</span>
        <span className="group-head-trail">From the pit wall's Radio tile</span>
      </h3>
      {radio.sent.length === 0 ? (
        <p className="muted engineer-none">{radio.canSend ? 'Nothing sent yet. Calls and target laps go to the wheel from the Radio tile.' : 'The driver needs to update Sprint to get radio messages.'}</p>
      ) : (
        radio.sent.map((sent) => {
          const delivery = deliveryStatus(sent.delivery)
          return (
            <div key={sent.id} className="list-row static engineer-radio-row">
              <span className="engineer-ellipsis">{sent.text}</span>
              <span className="muted tabular">{sentClock(sent.sentAt)}</span>
              <Status tone={delivery.tone}>{delivery.label}</Status>
            </div>
          )
        })
      )}
    </section>
  )
}

/**
 * The driver's rows: what goes to the engineer (the telemetry, and the session plan as the one
 * switch the driver decides on) and what the engineer sent; the message on the wheel can be marked
 * seen here too.
 */
function DriverRows({ link, marks, send }: { link: Linked; marks: CarMarks | null; send: Send }) {
  const planTitle = useId()
  const planHint = useId()
  return (
    <>
      <header className="engineer-head">
        <h2 className="engineer-title">Linked to your engineer</h2>
        <SessionAbout session={link.session} marks={marks} lap={null} />
      </header>
      <section className="flat-rows" aria-label="You share">
        <h3 className="group-head">You share</h3>
        <div className="list-row static engineer-share-row">
          <span className="engineer-row-name">Telemetry</span>
          <span className="muted engineer-ellipsis">{link.session ? 'Every lap you drive, live' : 'Goes to your engineer as soon as you drive'}</span>
        </div>
        <div className="list-row static engineer-share-row">
          <span id={planTitle} className="engineer-row-name">
            Session plan
          </span>
          <span id={planHint} className="muted engineer-ellipsis">
            {link.sharedPlan ? `${link.sharedPlan.name} — stints, targets, practice laps` : 'No plan is armed. Arm one in Plans and it goes with its stints and targets.'}
          </span>
          <Switch checked={link.sharingPlan} onChange={(share) => void send({ type: 'link.sharePlan', share })} aria-labelledby={planTitle} aria-describedby={planHint} />
        </div>
      </section>
      {link.radio?.side === 'Driver' && <FromEngineer radio={link.radio} send={send} />}
    </>
  )
}

/** On the driver's side, what the engineer sent; the message on the wheel can be marked seen here too. */
function FromEngineer({ radio, send }: { radio: Extract<LinkRadio, { side: 'Driver' }>; send: Send }) {
  return (
    <section className="flat-rows" aria-label="From your engineer">
      <h3 className="group-head">
        From your engineer <span className="group-head-count tabular">{radio.received.length}</span>
        <span className="group-head-trail">Any wheel button marks the message on the wheel seen</span>
      </h3>
      {radio.received.length === 0 ? (
        <p className="muted engineer-none">Nothing yet. Messages and target laps show on your wheel.</p>
      ) : (
        radio.received.map((message) => (
          <div key={message.id} className="list-row static engineer-radio-row">
            <span className="engineer-ellipsis">{message.text}</span>
            <span className="muted tabular">{sentClock(message.receivedAt)}</span>
            {radio.showing?.id === message.id ? (
              <button type="button" className="icon-button" aria-label="Got it" title="Got it" onClick={() => void send({ type: 'radio.acknowledge' })}>
                <Check size={16} />
              </button>
            ) : (
              <Status tone={message.seen ? 'success' : 'neutral'}>{message.seen ? 'Seen' : 'Missed'}</Status>
            )}
          </div>
        ))
      )}
    </section>
  )
}

/**
 * The link in the property panel: who is on the other end and its status, the connection (route,
 * delay, telemetry rate, loss), on the engineer's side what the driver shares, and Disconnect.
 */
function LinkPanel({ link, onDisconnect }: { link: Linked; onDisconnect: () => void }) {
  const status = linkStatus(link)
  const facts = linkFacts(link.health)
  const player = link.pitWall ? playerOf(link.pitWall.field) : null
  const engineer = link.role === 'Engineer'
  return (
    <PropertyPanel
      label="Live link"
      origin="Live link"
      title={engineer ? (player?.driver ?? 'The driver') : 'Your engineer'}
      meta={<Status tone={status.tone}>{status.label}</Status>}
      foot={
        <button type="button" className="button" onClick={onDisconnect}>
          <Unplug /> Disconnect
        </button>
      }
    >
      <PropertyGroup title="Connection">
        <PropertyRow label="Route">{facts.route}</PropertyRow>
        <PropertyRow label="Delay">
          <span className="tabular">{facts.delay}</span>
        </PropertyRow>
        <PropertyRow label="Telemetry">
          <span className="tabular">{facts.telemetry}</span>
        </PropertyRow>
        <PropertyRow label="Lost">
          <span className="tabular">{facts.lost}</span>
        </PropertyRow>
      </PropertyGroup>
      {engineer && (
        <PropertyGroup title="Shared by the driver">
          <PropertyRow label="Session plan">{sharedPlanName(link.pitWall)}</PropertyRow>
          <PropertyRow label="Radio">{radioReach(link.radio?.side === 'Engineer' ? link.radio : null)}</PropertyRow>
        </PropertyGroup>
      )}
    </PropertyPanel>
  )
}

/** The plan the driver shares, as the pit wall got it; until the first board arrives nothing is known. */
/** The driver's shared plan; nothing is known about it before their first pit wall arrives. */
const sharedPlanName = (pitWall: PitWall | null): string => (pitWall === null ? 'Waiting for the driver' : (pitWall.plan?.name ?? 'Not shared'))
