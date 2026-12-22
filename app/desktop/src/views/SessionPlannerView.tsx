import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronRight, CircleParking, CircleSlash, Clock, Flag, FolderOpen, Fuel, Gauge, ListChecks, LocateFixed, Pencil, Plus, Route, Settings, SlidersHorizontal, Timer, Trash2, Trophy, Zap, type LucideIcon } from 'lucide-react'
import { bridge } from '../bridge'
import { parseCarMarks, type CarMarks } from '../carMarks'
import type { PlanContextChoices, PlanDetection, PlanFuelPreview, PlanFuelRequest, PlanTargetOption, PlanTargetScopeGroup, RaceFuelEstimate, SprintCommand } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { ConfirmDialog, ContentDialog } from '../shell/ContentDialog'
import { DisplayButton } from '../shell/DisplayButton'
import { FilterButton, FilterSentences, type FilterModel } from '../shell/FilterBar'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { PageHeader } from '../shell/PageHeader'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PropertyGroup, PropertyPanel, PropertyRow, type PropertyFigure, type PropertyFigures } from '../shell/PropertyPanel'
import { applyFilters, displayChanged, toggleShown, type FilterSentence } from '../shell/listView'
import { viewLabel } from '../shell/nav'
import { usePageTools } from '../shell/pageTools'
import { PageListKeys, stepKey, useFolds, type PageList } from '../shell/pageList'
import { GroupHead } from '../shell/GroupHead'
import type { NavigationTarget } from '../shell/ViewRouter'
import { usePageUp } from '../shell/pageUp'
import { SkeletonListCard, SkeletonPage } from '../shell/Skeleton'
import { Status } from '../shell/Status'
import { Switch } from '../shell/Switch'
import { describeTelemetry } from '../shell/telemetry'
import { ListRow } from './SettingsLayout'
import { CarName, Flag as CountryFlag, MakerLogo, TrackName } from './CarBadges'
import {
  buildPlanClearTarget,
  buildPlanCreate,
  buildPlanDelete,
  buildPlanSetTarget,
  buildPlanUpdate,
  buildPlannerSettings,
  energyFacts,
  figureNote,
  figurePlaceholder,
  figureSource,
  figureText,
  figureValue,
  fuelGap,
  planFuelRequest,
  prefillFigures,
  sameContext,
  settledFigure,
  typedFigure,
  arrangePlans,
  formatLapTime,
  formatRaceLength,
  headlineTarget,
  isDone,
  isPickedTarget,
  KIND_LABELS,
  lengthChoices,
  maxRaceLength,
  PLAN_COLUMNS,
  PLAN_GROUPINGS,
  PLAN_KINDS,
  PLAN_LIMITS,
  PLAN_ORDERINGS,
  ENERGY_SHARES,
  KIND_LENGTHS,
  minutesLabel,
  newPlanAnswers,
  newPlanInput,
  parsePlans,
  percentLabel,
  planFilterProperties,
  planLapStats,
  planControl,
  planOrigin,
  planSteps,
  planWhen,
  planWhere,
  practiceSummary,
  raceKindLabel,
  raceLengthShort,
  raceLengthUnit,
  readGamePlace,
  readPlannerSettings,
  RESERVE_CHOICES,
  reserveLabel,
  reserveNote,
  SPRINT_PLANS_DISPLAY,
  stintNote,
  stintsLabel,
  stopsFacts,
  STATISTIC_LABELS,
  CLEAN_PACE_NOTE,
  tankChoices,
  targetSummary,
  targetTierNote,
  targetsFor,
  whereLabel,
  withDetectedLength,
  withKind,
} from './SessionPlannerDomain'
import type {
  CreatePlanInput,
  EnergyFacts,
  FigureField,
  FuelHistoryChoice,
  NewPlanAnswers,
  PlanContextNames,
  PlanColumn,
  PlanFigures,
  PlanGroup,
  PlanControl,
  PlanKind,
  PlanLaps,
  PlanSession,
  PlannerSettings,
  PlansDisplay,
  PlanTarget,
  SegmentKind,
  SessionPlan,
  StepState,
} from './SessionPlannerDomain'
import { formatGap, parseAnalysisState } from './AnalysisDomain'
import { planLaps, weekendSession } from './SessionsDomain'
import { presetChoices } from './choices'
import { PlanPicker } from './PlanPicker'
import { commandErrorMessage } from './DevicesDomain'
import './SessionPlannerView.css'

/**
 * Plans: a race weekend's plan (docs/internals/session-planner.md, docs/design/DESIGN.md → Plans).
 *
 * The page lands on the plan list, one flat list (Coming up, then Done) with Filter and Display in
 * the toolbar and the picked plan in the property panel. A plan opens full width from the panel's
 * Open plan, a double-click or Enter; the toolbar's path ("Plans › plan") leads back. Leaving the
 * page closes the plan, because the router remounts the view.
 *
 * An opened plan is its weekend down the page: Practice, Qualifying when it has one, then the Race,
 * on a line filled up to the session the game is in. A plan follows the game by itself (the host
 * arms the newest plan for the car and track the game is at, opens its sessions as the game reaches
 * them and finishes it when the game leaves the race: `SessionPlannerService`), so there is nothing
 * to arm or start here. Three controls show only while they apply (`planControl`), in the plan page's
 * toolbar and at the panel's foot: Not this one on an armed plan, Finish on a tracking one, Follow
 * this plan on a draft at the game's car and track while no plan is active. Its rules are pickers
 * in the property panel that apply at once.
 *
 * Targets are picked from laps that were driven (`GET /api/planner/targets`, `plan.setTarget`),
 * never typed. New plan and the fuel calculator are dialogs of their own (File › New plan…,
 * Tools › Fuel calculator…, which open them here through `openDialog`). The race fuel each plan
 * shows is the host's (`state.planFuel`).
 */
export function SessionPlannerView({
  runtime,
  send,
  focusPlanId,
  openDialog,
  onOpenItem,
}: {
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  /** A plan to open on mount (Overview's plan tile), applied once — see the effect below. */
  focusPlanId?: string
  /** A dialog to open on mount (File › New plan…, Tools › Fuel calculator…), applied once. */
  openDialog?: 'create' | 'calculator'
  /** Opens the plan's weekend in Sessions (Open weekend). */
  onOpenItem: (target: NavigationTarget) => void
}) {
  const sprint = runtime.kind === 'ready' ? runtime.sprint : null
  const plans = sprint ? parsePlans(sprint.plans) : []
  const planFuel = sprint?.planFuel ?? {}
  const planMarks = sprint?.planMarks ?? {}
  const settings = readPlannerSettings(sprint?.settings ?? {})
  const gameLive = sprint !== null && describeTelemetry(sprint.telemetry).tone === 'live'
  const place = sprint ? readGamePlace(sprint.settings, gameLive) : null
  const [openId, setOpenId] = useState<string | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<PlannerDialog | null>(null)
  const [menu, setMenu] = useState<{ planId: string; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [sentences, setSentences] = useState<FilterSentence[]>([])
  // Display lasts while Sprint runs: settings have no place for a list's view yet.
  const [display, setDisplay] = useState<PlansDisplay>(SPRINT_PLANS_DISPLAY)
  const folds = useFolds()

  // `focusPlanId` and `openDialog` only ever name something for one render (the shell clears them
  // right after handing them off — see App.tsx), so each applies once; a plan that no longer
  // exists is silently ignored.
  useEffect(() => {
    if (focusPlanId && plans.some((plan) => plan.id === focusPlanId)) setOpenId(focusPlanId)
  }, [focusPlanId, plans])
  useEffect(() => {
    if (openDialog) setDialog({ kind: openDialog })
  }, [openDialog])

  const opened = openId ? (plans.find((plan) => plan.id === openId) ?? null) : null
  usePageUp(opened ? 'All plans' : null, () => setOpenId(null))
  const listed = !opened && plans.length > 0
  const tools = usePageTools({ filter: listed, display: listed })

  if (runtime.kind === 'loading') {
    return (
      <SkeletonPage className="planner-page">
        <PageHeader title="Plans" />
        <SkeletonListCard rows={3} columns={5} />
        <SkeletonListCard rows={2} columns={5} offset={3} />
      </SkeletonPage>
    )
  }

  const runAction = async (command: SprintCommand) => {
    setActionError(null)
    try {
      await send(command)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The plan could not be updated.')
    }
  }

  const deletePlan = (plan: SessionPlan) => {
    setDialog(null)
    if (openId === plan.id) setOpenId(null)
    void runAction(buildPlanDelete(plan.id))
  }

  // What names a car or a track at a glance in Filter's menu: the maker's logo, the country's flag.
  const marksOfCar = new Map(plans.map((plan) => [marksOf(planMarks, plan).car, marksOf(planMarks, plan).make]))
  const countries = new Map(plans.map((plan) => [plan.track, marksOf(planMarks, plan).country]))
  const filterModel: FilterModel<SessionPlan> = {
    items: plans,
    properties: planFilterProperties(planMarks),
    sentences,
    onChange: setSentences,
    valueIcon: (property, value) =>
      property === 'car' ? <MakerLogo make={marksOfCar.get(value) ?? null} small /> : property === 'track' ? <CountryFlag country={countries.get(value) ?? null} /> : null,
  }
  const filtered = applyFilters(plans, filterModel.properties, sentences)
  const groups = arrangePlans(filtered, display)
  const shownPlans = groups.flatMap((group) => group.plans)
  // The picked plan while it is in the list, else the first one there.
  const picked = shownPlans.find((plan) => plan.id === pickedId) ?? shownPlans[0] ?? null
  const menuPlan = menu ? (plans.find((plan) => plan.id === menu.planId) ?? null) : null
  // The list keys walk the plans as shown; T folds the picked plan's group (a grouped list only).
  const unfolded = groups.filter((group) => !(group.title && folds.folded.has(group.title))).flatMap((group) => group.plans)
  const pickedGroup = picked ? groups.find((group) => group.title && group.plans.includes(picked)) : undefined
  const listing = !opened && unfolded.length > 0
  const listKeys: PageList = {
    move: listing
      ? (step) =>
          setPickedId(
            stepKey(
              unfolded.map((plan) => plan.id),
              picked?.id ?? null,
              step,
            ),
          )
      : null,
    open: listing && picked ? () => setOpenId(picked.id) : null,
    fold: !opened && pickedGroup ? () => folds.toggle(pickedGroup.title) : null,
  }
  const corpus = sprint ? parseAnalysisState(sprint).sessions : []
  const weekendOf = opened ? weekendSession(corpus, plans, opened.id) : null
  // A plan's own laps by session, from the sessions its weekend holds (Sessions shows the same weekend).
  const lapsOf = (plan: SessionPlan) => planLaps(corpus, plans, plan.id)

  const errorBar = actionError && (
    <div className="infobar error" role="alert">
      <span className="infobar-icon">!</span>
      <strong className="infobar-title">Plan not updated</strong>
      <span className="infobar-message">{actionError}</span>
      <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setActionError(null)}>
        <DismissGlyph />
      </button>
    </div>
  )

  return (
    <div className="planner-page">
      <PageListKeys list={listKeys} picked=".planner-row.selected" />
      {opened ? (
        <>
          <PageHeader title="Plans">
            <PlanControlButton control={planControl(opened, plans, place)} onCommand={(command) => void runAction(command)} />
            <button type="button" className="button subtle" onClick={() => setDialog({ kind: 'delete', plan: opened })}>
              <Trash2 /> Delete…
            </button>
            <button
              type="button"
              className="button subtle"
              disabled={weekendOf === null}
              title={weekendOf === null ? 'Opens once this plan has driven a session' : 'This plan’s weekend, in Sessions'}
              onClick={() => weekendOf !== null && onOpenItem({ view: 'Analysis', weekendOf })}
            >
              <ArrowUpRight /> Open weekend
            </button>
          </PageHeader>
          <PageCrumbs root={{ label: viewLabel('SessionPlanner'), go: () => setOpenId(null) }} trail={[{ label: opened.name }]} />
          {errorBar}
          <PlanPage
            plan={opened}
            fuel={planFuel[opened.id] ?? null}
            marks={marksOf(planMarks, opened)}
            gameLive={gameLive}
            laps={lapsOf(opened)}
            onCommand={(command) => void runAction(command)}
          />
        </>
      ) : (
        <>
          <PageHeader title="Plans">
            {listed && (
              <>
                <FilterButton open={tools.open === 'filter'} onOpenChange={(open) => tools.setOpen(open ? 'filter' : null)} model={filterModel} />
                <DisplayButton
                  open={tools.open === 'display'}
                  onOpenChange={(open) => tools.setOpen(open ? 'display' : null)}
                  rows={[
                    { label: 'Grouping', value: display.group, options: PLAN_GROUPINGS, onChange: (id) => setDisplay({ ...display, group: PLAN_GROUPINGS.find((option) => option.id === id)?.id ?? display.group }) },
                    { label: 'Ordering', value: display.order, options: PLAN_ORDERINGS, onChange: (id) => setDisplay({ ...display, order: PLAN_ORDERINGS.find((option) => option.id === id)?.id ?? display.order }) },
                  ]}
                  properties={{
                    items: PLAN_COLUMNS.map((column) => ({ ...column, on: display.shown.includes(column.id) })),
                    onToggle: (id) => {
                      const column = PLAN_COLUMNS.find((candidate) => candidate.id === id)
                      if (column) setDisplay({ ...display, shown: toggleShown(display.shown, column.id, PLAN_COLUMN_ORDER) })
                    },
                  }}
                  changed={displayChanged(display, SPRINT_PLANS_DISPLAY)}
                  onReset={() => setDisplay(SPRINT_PLANS_DISPLAY)}
                />
              </>
            )}
            <button type="button" className="button subtle" onClick={() => setDialog({ kind: 'settings' })}>
              <Settings /> Plan settings
            </button>
            <button type="button" className="button primary" onClick={() => setDialog({ kind: 'create' })}>
              <Plus /> New plan
            </button>
          </PageHeader>
          {listed && <FilterSentences model={filterModel} count={`${filtered.length} of ${plansCount(plans.length)}`} />}
          {errorBar}
          {plans.length === 0 ? (
            <div className="empty-state">
              <ListChecks size={28} strokeWidth={1.5} />
              <h2>No plans yet</h2>
              <p>A plan follows a race weekend: what you chase in qualifying and the race, and the fuel it takes.</p>
            </div>
          ) : (
            <div className="property-split">
              <div className="property-split-main">
                {shownPlans.length === 0 ? (
                  <p className="muted planner-none">No plans match.</p>
                ) : (
                  <PlanList
                    groups={groups}
                    shown={display.shown}
                    marks={planMarks}
                    gameLive={gameLive}
                    pickedId={picked?.id ?? null}
                    folded={folds.folded}
                    onFold={folds.toggle}
                    onPick={setPickedId}
                    onOpen={setOpenId}
                    onDelete={(plan) => setDialog({ kind: 'delete', plan })}
                    onMenu={(plan, event) => {
                      event.preventDefault()
                      setPickedId(plan.id)
                      setMenu({ planId: plan.id, anchor: menuAnchor(event), origin: event.currentTarget })
                    }}
                  />
                )}
              </div>
              {picked && (
                <PlanSummary
                  plan={picked}
                  fuel={planFuel[picked.id] ?? null}
                  marks={marksOf(planMarks, picked)}
                  gameLive={gameLive}
                  laps={lapsOf(picked)}
                  control={planControl(picked, plans, place)}
                  onOpen={() => setOpenId(picked.id)}
                  onCommand={(command) => void runAction(command)}
                />
              )}
            </div>
          )}
        </>
      )}

      {menu && menuPlan && (
        <MenuLayer
          anchor={menu.anchor}
          label={menuPlan.name}
          width={200}
          onClose={() => {
            menu.origin.focus()
            setMenu(null)
          }}
        >
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenu(null)
              setOpenId(menuPlan.id)
            }}
          >
            <FolderOpen />
            <span className="menu-item-label">Open plan</span>
            <kbd className="kbd">Enter</kbd>
          </button>
          <button
            type="button"
            className="menu-item destructive"
            onClick={() => {
              setMenu(null)
              setDialog({ kind: 'delete', plan: menuPlan })
            }}
          >
            <Trash2 />
            <span className="menu-item-label">Delete…</span>
            <kbd className="kbd">Del</kbd>
          </button>
        </MenuLayer>
      )}

      {(dialog?.kind === 'create' || dialog?.kind === 'calculator') && (
        <NewPlanDialog
          kind={dialog.kind}
          reserve={settings.fuelReserveLaps}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            await send(buildPlanCreate(input))
            setDialog(null)
          }}
        />
      )}

      {dialog?.kind === 'delete' && (
        // A destructive action never takes Enter, so Cancel holds focus (ConfirmDialog's default).
        <ConfirmDialog
          title="Delete plan?"
          message={<>“{dialog.plan.name}” is deleted. This cannot be undone. The sessions it drove stay in Sessions.</>}
          confirmLabel="Delete"
          destructive
          className="planner-confirm"
          closeOnSmokeClick
          onConfirm={() => deletePlan(dialog.plan)}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'settings' && <PlannerSettingsDialog settings={settings} onChange={(patch) => void runAction(buildPlannerSettings(patch))} onClose={() => setDialog(null)} />}
    </div>
  )
}

type PlannerDialog = { kind: 'create' } | { kind: 'calculator' } | { kind: 'settings' } | { kind: 'delete'; plan: SessionPlan }

const PLAN_COLUMN_ORDER: readonly PlanColumn[] = PLAN_COLUMNS.map((column) => column.id)

/** How a plan's car and track are shown; just its car's name from a host that sent no marks. */
const marksOf = (planMarks: Record<string, CarMarks>, plan: SessionPlan): CarMarks => planMarks[plan.id] ?? parseCarMarks(null, plan.car)

const plansCount = (count: number) => `${count} ${count === 1 ? 'plan' : 'plans'}`

const lapsLabel = (laps: number) => `${laps} ${laps === 1 ? 'lap' : 'laps'}`

const formatDay = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Where a row's menu opens: at the pointer, or inside the row for the context-menu key. */
const menuAnchor = (event: ReactMouseEvent<HTMLElement>): MenuAnchor => {
  if (event.clientX > 0 || event.clientY > 0) return { x: event.clientX, y: event.clientY }
  const box = event.currentTarget.getBoundingClientRect()
  return { x: box.left + 16, y: box.top + 16 }
}

// ── The plan list ──────────────────────────────────────────────────────────

const COLUMN_HEADS: Readonly<Record<Exclude<PlanColumn, 'kind'>, string>> = { track: 'Track', where: 'Where', race: 'Race', target: 'Target', when: 'When' }

/** A column that holds a figure lines up at its right. */
const isFigure = (column: PlanColumn) => column === 'race' || column === 'target' || column === 'when'

/**
 * The plans as flat rows under their group heads, which fold them away: name with its race kind,
 * the track, where the plan is, the race's length, the race target and when. A click picks a plan
 * for the panel; a double-click or Enter opens it, Delete deletes it after a confirm, the context
 * menu has both.
 */
function PlanList({
  groups,
  shown,
  marks,
  gameLive,
  pickedId,
  folded,
  onFold,
  onPick,
  onOpen,
  onDelete,
  onMenu,
}: {
  groups: readonly PlanGroup[]
  shown: readonly PlanColumn[]
  marks: Record<string, CarMarks>
  gameLive: boolean
  pickedId: string | null
  /** The groups folded away, by title. */
  folded: ReadonlySet<string>
  onFold: (title: string) => void
  onPick: (planId: string) => void
  onOpen: (planId: string) => void
  onDelete: (plan: SessionPlan) => void
  onMenu: (plan: SessionPlan, event: ReactMouseEvent<HTMLElement>) => void
}) {
  const columns = shown.filter((column): column is Exclude<PlanColumn, 'kind'> => column !== 'kind')
  // Each column's width lives in SessionPlannerView.css by its `planner-cell-*` class, heads and cells alike.
  const cellClass = (column: Exclude<PlanColumn, 'kind'>) => (isFigure(column) ? `planner-figure tabular planner-cell-${column}` : `planner-cell-${column}`)
  const now = new Date()
  const cell = (plan: SessionPlan, column: Exclude<PlanColumn, 'kind'>): ReactNode => {
    switch (column) {
      case 'track':
        return plan.track ? <TrackName track={plan.track} country={marksOf(marks, plan).country} /> : '—'
      case 'where': {
        const where = planWhere(plan, gameLive)
        return where.kind === 'live' ? (
          <Status tone="info" quiet>
            {where.session}
          </Status>
        ) : (
          whereLabel(where)
        )
      }
      case 'race':
        return plan.raceLengthFormat === 'Unknown' ? '—' : raceLengthShort(plan)
      case 'target': {
        const target = headlineTarget(plan)
        return target ? formatLapTime(target.lapTimeSeconds) : '—'
      }
      case 'when':
        return planWhen(plan, now)
    }
  }

  return (
    <div className="planner-list" role="grid" aria-label="Plans">
      <div className="list-header" role="row">
        <span role="columnheader" className="planner-cell-plan">
          Plan
        </span>
        {columns.map((column) => (
          <span key={column} role="columnheader" className={cellClass(column)}>
            {COLUMN_HEADS[column]}
          </span>
        ))}
      </div>
      {groups.map((group) => (
        <div key={group.title || 'all'} role="rowgroup" aria-label={group.title || 'Plans'}>
          {group.title && (
            <GroupHead folded={folded.has(group.title)} onToggle={() => onFold(group.title)}>
              {group.title} <span className="group-head-count tabular">{group.plans.length}</span>
            </GroupHead>
          )}
          {!(group.title && folded.has(group.title)) && (
          <div className="flat-rows">
            {group.plans.map((plan) => {
              const kind = raceKindLabel(plan)
              const picked = plan.id === pickedId
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="row"
                  className={picked ? 'list-row planner-row selected' : 'list-row planner-row'}
                  aria-selected={picked}
                  onClick={() => onPick(plan.id)}
                  onDoubleClick={() => onOpen(plan.id)}
                  onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      onOpen(plan.id)
                    } else if (event.key === 'Delete') {
                      event.preventDefault()
                      onDelete(plan)
                    }
                  }}
                  onContextMenu={(event) => onMenu(plan, event)}
                >
                  <span className="planner-row-plan planner-cell-plan" role="gridcell">
                    <MakerLogo make={marksOf(marks, plan).make} small />
                    <span className="planner-row-name">{plan.name}</span>
                    {kind && shown.includes('kind') && <span className="chip chip-muted">{kind}</span>}
                  </span>
                  {columns.map((column) => (
                    <span key={column} role="gridcell" className={cellClass(column)}>
                      {cell(plan, column)}
                    </span>
                  ))}
                </button>
              )
            })}
          </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** A step's state as its head says it: "Now" as a live status, the others quietly. */
function StepStateLabel({ state }: { state: StepState }) {
  if (state === 'now')
    return (
      <Status tone="info" quiet>
        Now
      </Status>
    )
  return <span className="muted">{STEP_STATES[state]}</span>
}

const STEP_STATES: Readonly<Record<Exclude<StepState, 'now'>, string>> = { next: 'Next', then: 'Then', done: 'Done', skipped: 'Not driven' }

/** The race's share of virtual energy as a figure ("96 %"), or its fuel when the car has none. */
function energyOrFuel(energy: EnergyFacts | null, fuel: RaceFuelEstimate | null): PropertyFigure {
  if (energy) return { label: 'Energy', value: energy.race !== null ? percentLabel(energy.race) : '—' }
  return { label: 'Fuel', value: fuel?.totalLiters != null ? `${Math.ceil(fuel.totalLiters)} l` : '—' }
}

/** "1 lap spare", "no spare": the laps the race keeps on top. */
const spareLabel = (laps: number) => (laps === 0 ? 'no spare' : `${lapsLabel(laps)} spare`)

/**
 * The picked plan beside the list: what it is for, its car and track, three figures (qualifying
 * target, race pace, the race's energy or fuel), its sessions with where each stands (practice
 * with the laps the plan drove there), its rules, and at its foot Open plan, then its control while
 * one applies (`planControl`).
 */
function PlanSummary({
  plan,
  fuel,
  marks,
  gameLive,
  laps,
  control,
  onOpen,
  onCommand,
}: {
  plan: SessionPlan
  fuel: RaceFuelEstimate | null
  marks: CarMarks
  gameLive: boolean
  /** The plan's own laps by session (SessionsDomain `planLaps`). */
  laps: PlanLaps
  control: PlanControl | null
  onOpen: () => void
  onCommand: (command: SprintCommand) => void
}) {
  const energy = energyFacts(plan, fuel)
  const qualifying = targetsFor(plan, 'Qualifying')?.lapTime ?? null
  const race = targetsFor(plan, 'Race')?.lapTime ?? null
  const figures: PropertyFigures = plan.qualifyingIncluded
    ? [{ label: 'Qualifying', value: qualifying ? formatLapTime(qualifying.lapTimeSeconds) : '—' }, { label: 'Race pace', value: race ? formatLapTime(race.lapTimeSeconds) : '—' }, energyOrFuel(energy, fuel)]
    : [{ label: 'Race pace', value: race ? formatLapTime(race.lapTimeSeconds) : '—' }, energyOrFuel(energy, fuel)]
  const sessionFigure = (session: PlanSession): string => {
    switch (session) {
      case 'Practice':
        return laps.Practice > 0 ? lapsLabel(laps.Practice) : ''
      case 'Qualifying':
        return qualifying ? formatLapTime(qualifying.lapTimeSeconds) : ''
      case 'Race':
        return fuel?.laps != null ? `≈${lapsLabel(fuel.laps)}` : plan.raceLengthFormat === 'Unknown' ? '' : raceLengthShort(plan)
    }
  }

  return (
    <PropertyPanel
      label={plan.name}
      origin={planOrigin(plan)}
      title={plan.name}
      meta={
        (plan.car || plan.track) && (
          <span className="planner-panel-place">
            {plan.car && <CarName marks={marks} />}
            {plan.track && <TrackName track={plan.track} country={marks.country} />}
          </span>
        )
      }
      figures={figures}
      foot={
        <>
          <button type="button" className="button" onClick={onOpen}>
            Open plan
          </button>
          <PlanControlButton control={control} onCommand={onCommand} />
        </>
      }
    >
      <PropertyGroup title="Sessions">
        {planSteps(plan, gameLive, laps).map((step) => (
          <PropertyRow key={step.session} label={step.session}>
            <span className="planner-session-row">
              <StepStateLabel state={step.state} />
              <span className="tabular">{sessionFigure(step.session)}</span>
            </span>
          </PropertyRow>
        ))}
      </PropertyGroup>
      <PropertyGroup title="Rules">
        <PropertyRow label="Setup">{plan.setupReferences.length > 0 ? plan.setupReferences.join(', ') : 'Any'}</PropertyRow>
        {plan.tankLimitLiters !== null && <PropertyRow label="Tank">{`${plan.tankLimitLiters} l`}</PropertyRow>}
        {(energy !== null || plan.virtualEnergyPercent !== null) && <PropertyRow label="Energy">{`${plan.virtualEnergyPercent ?? 100} % · ${spareLabel(plan.fuelReserveLaps)}`}</PropertyRow>}
        {energy === null && plan.virtualEnergyPercent === null && <PropertyRow label="Spare">{reserveLabel(plan.fuelReserveLaps)}</PropertyRow>}
      </PropertyGroup>
    </PropertyPanel>
  )
}

const CONTROL_ICONS: Readonly<Record<PlanControl['kind'], LucideIcon>> = { decline: CircleSlash, finish: Flag, follow: LocateFixed }

/** Not this one on an armed plan, Finish on a tracking one, Follow this plan on a draft at the game's place (`planControl`); nothing otherwise. */
function PlanControlButton({ control, onCommand }: { control: PlanControl | null; onCommand: (command: SprintCommand) => void }) {
  if (!control) return null
  const Icon = CONTROL_ICONS[control.kind]
  return (
    // `tool` keeps the label in the page toolbar: the one action that applies right now must read, not hide behind an icon.
    <button type="button" className="button subtle tool" title={control.title} onClick={() => onCommand(control.command)}>
      <Icon /> {control.label}
    </button>
  )
}

// ── An opened plan ─────────────────────────────────────────────────────────

const STEP_ICONS: Readonly<Record<PlanSession, LucideIcon>> = { Practice: Route, Qualifying: Timer, Race: Flag }

/**
 * The plan's targets choices, read when the plan opens and again when it records a lap (a new
 * lap can be a new fastest). A focused host endpoint: they come from every lap-history file. For
 * a qualifying target (`kind`) only laps with their line: a lap with only its time cannot drive
 * the delta along the lap.
 */
function usePlanTargets(plan: SessionPlan, kind?: 'Qualifying'): PlanTargetScopeGroup[] | null {
  const [groups, setGroups] = useState<PlanTargetScopeGroup[] | null>(null)
  const { laps } = planLapStats(plan)
  useEffect(() => {
    let live = true
    void bridge.planTargets(plan.id, kind).then((loaded) => {
      if (live) setGroups(loaded)
    })
    return () => {
      live = false
    }
  }, [plan.id, laps, kind])
  return groups
}

/**
 * The plan page: the weekend's sessions down the page, each a step with its one figure and where
 * it comes from, then its facts as tiles (practice: laps, energy, fuel; qualifying: the gap to your
 * practice best, the wheel's delta; race: length, energy with its meter, fuel, stops; energy only
 * for a car that has it); the plan's rules in the property panel. A target changes through
 * Change, from laps that were driven.
 */
function PlanPage({
  plan,
  fuel,
  marks,
  gameLive,
  laps,
  onCommand,
}: {
  plan: SessionPlan
  fuel: RaceFuelEstimate | null
  marks: CarMarks
  gameLive: boolean
  /** The plan's own laps by session (SessionsDomain `planLaps`). */
  laps: PlanLaps
  onCommand: (command: SprintCommand) => void
}) {
  const groups = usePlanTargets(plan)
  const qualifyingGroups = usePlanTargets(plan, 'Qualifying')
  const [picking, setPicking] = useState<SegmentKind | null>(null)
  const pickingGroups = picking === 'Qualifying' ? qualifyingGroups : groups
  const practice = groups === null ? undefined : practiceSummary(groups)
  const energy = energyFacts(plan, fuel)
  const warning = plan.warnings.length > 0 ? plan.warnings[plan.warnings.length - 1] : null
  const canPick = (session: SegmentKind) => {
    const choices = session === 'Qualifying' ? qualifyingGroups : groups
    return choices !== null && choices.length > 0
  }

  // Change shows while a target is set, even with no laps to pick from: the dialog can clear it.
  const targetStep = (session: SegmentKind, state: StepState, label: string): StepFigure => {
    const target = targetsFor(plan, session)?.lapTime ?? null
    return {
      label,
      value: target ? formatLapTime(target.lapTimeSeconds) : '—',
      note: target ? targetSummary(target) : canPick(session) ? 'No target yet' : session === 'Qualifying' ? 'Drive a lap here to pick one' : 'Drive or import laps here to pick one',
      title: target ? targetTierNote(target) : undefined,
      action:
        (target !== null || canPick(session)) && state !== 'done' && state !== 'skipped' ? (
          <button type="button" className="button subtle" onClick={() => setPicking(session)}>
            <Pencil /> {target ? 'Change' : 'Pick…'}
          </button>
        ) : null,
    }
  }

  return (
    <div className="property-split">
      <div className="property-split-main">
        {warning && (
          <div className="infobar warning" role="alert">
            <span className="infobar-icon">!</span>
            <strong className="infobar-title">Check the plan</strong>
            <span className="infobar-message">{warning.message}</span>
          </div>
        )}
        <ol className="planner-steps" aria-label="Sessions">
          {planSteps(plan, gameLive, laps).map((step) =>
            step.session === 'Practice' ? (
              <PlanStep
                key={step.session}
                session={step.session}
                state={step.state}
                figure={{
                  label: 'Best',
                  value: practice ? formatLapTime(practice.best) : '—',
                  note: practice ? `clean pace ${formatLapTime(practice.pace)}` : practice === undefined ? 'Reading your laps…' : 'No practice laps here yet',
                  title: practice ? CLEAN_PACE_NOTE : undefined,
                  action: null,
                }}
              >
                <PracticeTiles laps={laps.Practice} energy={energy} fuel={fuel} />
              </PlanStep>
            ) : step.session === 'Qualifying' ? (
              <PlanStep key={step.session} session={step.session} state={step.state} figure={targetStep('Qualifying', step.state, 'Target')}>
                <QualifyingTiles target={targetsFor(plan, 'Qualifying')?.lapTime ?? null} practice={practice ?? null} />
              </PlanStep>
            ) : (
              <PlanStep key={step.session} session={step.session} state={step.state} figure={targetStep('Race', step.state, 'Pace')}>
                <RaceTiles plan={plan} energy={energy} fuel={fuel} />
              </PlanStep>
            ),
          )}
        </ol>
      </div>
      <PlanProperties plan={plan} marks={marks} energy={energy} onCommand={onCommand} />

      {picking && pickingGroups && (
        <TargetDialog
          kind={picking}
          groups={pickingGroups}
          current={targetsFor(plan, picking)?.lapTime ?? null}
          fromNextLap={plan.status === 'Tracking'}
          onPick={(option) => {
            setPicking(null)
            onCommand(buildPlanSetTarget(plan.id, picking, option))
          }}
          onClear={() => {
            setPicking(null)
            onCommand(buildPlanClearTarget(plan.id, picking))
          }}
          onCancel={() => setPicking(null)}
        />
      )}
    </div>
  )
}

/** A step's one figure: what it is, the value, where it comes from, and the step's action. */
type StepFigure = { label: string; value: string; note: string; title: string | undefined; action: ReactNode }

/** One session of the plan page: its dot on the line, its head with where it stands, the figure, its facts. */
function PlanStep({ session, state, figure, children }: { session: PlanSession; state: StepState; figure: StepFigure; children?: ReactNode }) {
  const Icon = STEP_ICONS[session]
  return (
    <li className={`planner-step ${state}`} aria-label={session}>
      <span className="planner-step-dot" aria-hidden="true">
        {state === 'done' && <Check />}
      </span>
      <section className="card planner-step-card">
        <div className="planner-step-head">
          <Icon size={15} className="planner-step-icon" aria-hidden="true" />
          <h3 className="card-title">{session}</h3>
          <StepStateLabel state={state} />
        </div>
        <div className="planner-step-body">
          <span className="planner-step-figure" title={figure.title}>
            <span className="muted">{figure.label}</span>
            <span className="kpi-value tabular">{figure.value}</span>
            <span className="muted">{figure.note}</span>
          </span>
          <div className="planner-step-facts-slot">{children}</div>
          <span className="planner-step-action">{figure.action}</span>
        </div>
      </section>
    </li>
  )
}

const ENERGY_ICON = <Zap size={15} className="planner-energy" aria-hidden="true" />
const FUEL_ICON = <Fuel size={15} className="planner-fuel" aria-hidden="true" />
const CLOCK_ICON = <Clock size={15} className="muted" aria-hidden="true" />
const STOPS_ICON = <CircleParking size={15} className="muted" aria-hidden="true" />
const DELTA_ICON = <Gauge size={15} className="muted" aria-hidden="true" />

/** One fact of a step as a small tile: its icon and name, the value, a line under it. */
function FactTile({ icon, label, value, sub, children }: { icon: ReactNode; label: string; value: string; sub: string; children?: ReactNode }) {
  return (
    <div className="planner-fact-tile">
      <span className="planner-fact-tile-head">
        {icon}
        <span className="muted">{label}</span>
      </span>
      <span className="planner-fact-tile-value tabular">{value}</span>
      {children}
      <span className="muted tabular planner-fact-tile-sub">{sub}</span>
    </div>
  )
}

/** "5.1 l": litres a lap as the tiles print them. */
const litres = (value: number) => `${value.toFixed(1)} l`

/**
 * Practice's tiles: the laps this plan drove in practice (its own, as Plans' panel counts them), a
 * lap's energy (a car with virtual energy) and fuel — those two from every lap at the car and track.
 */
function PracticeTiles({ laps, energy, fuel }: { laps: number; energy: EnergyFacts | null; fuel: RaceFuelEstimate | null }) {
  const perLap = fuel?.fuelPerLap ?? null
  return (
    <div className="planner-fact-tiles">
      <FactTile icon={CLOCK_ICON} label="Laps" value={String(laps)} sub="in this plan" />
      {energy && <FactTile icon={ENERGY_ICON} label="Energy" value={percentLabel(energy.perLap)} sub={`a lap · ${energy.lapsOnFull.toFixed(1)} laps on full`} />}
      <FactTile icon={FUEL_ICON} label="Fuel" value={perLap ? litres(perLap.value) : '—'} sub={perLap ? `a lap · ${figureSource(perLap)}` : 'a lap · not known yet'} />
    </div>
  )
}

/** Qualifying's tiles: how far the target is from your practice best, and the delta the wheel shows against it. */
function QualifyingTiles({ target, practice }: { target: PlanTarget | null; practice: { best: number } | null }) {
  return (
    <div className="planner-fact-tiles">
      <FactTile
        icon={CLOCK_ICON}
        label="Gap"
        value={target && practice ? formatGap(target.lapTimeSeconds - practice.best) : '—'}
        sub={practice ? `to your practice best ${formatLapTime(practice.best)}` : 'needs a practice lap'}
      />
      <FactTile icon={DELTA_ICON} label="Delta" value={target ? 'On the wheel' : '—'} sub={target ? `against this lap · ${targetTierNote(target)}` : 'once there is a target'} />
    </div>
  )
}

/** The race's tiles: its length, the energy it takes against what the race allows (with its meter), the fuel and the stops. */
function RaceTiles({ plan, energy, fuel }: { plan: SessionPlan; energy: EnergyFacts | null; fuel: RaceFuelEstimate | null }) {
  const laps = fuel?.laps ?? null
  const stops = stopsFacts(fuel)
  const perLap = fuel?.fuelPerLap ?? null
  return (
    <div className="planner-fact-tiles">
      <FactTile
        icon={CLOCK_ICON}
        label="Length"
        value={plan.raceLengthFormat === 'Unknown' ? '—' : raceLengthShort(plan)}
        sub={laps !== null && plan.raceLengthFormat === 'TimeBased' ? `≈${lapsLabel(laps)}` : plan.raceLengthFormat === 'Unknown' ? 'not set' : 'set by laps'}
      />
      {energy && (
        <FactTile icon={ENERGY_ICON} label="Energy" value={energy.race !== null ? percentLabel(energy.race) : '—'} sub={energy.race !== null ? `of ${energy.allowed} % · ${spareLabel(energy.spareLaps)}` : 'needs the race’s laps'}>
          {energy.race !== null && <EnergyMeter energy={energy} race={energy.race} />}
        </FactTile>
      )}
      <FactTile
        icon={FUEL_ICON}
        label="Fuel"
        value={fuel?.totalLiters != null ? `${Math.ceil(fuel.totalLiters)} l` : '—'}
        sub={fuel?.totalLiters != null ? (perLap ? `${litres(perLap.value)} a lap` : reserveNote(fuel.reserveLaps)) : 'needs a lap time and fuel'}
      />
      <FactTile icon={STOPS_ICON} label="Stops" value={stops?.value ?? '—'} sub={stops?.sub ?? 'needs the tank size'} />
    </div>
  )
}

/** The energy the race takes against what it allows: the laps' share, then the spare laps' in a quieter fill. */
function EnergyMeter({ energy, race }: { energy: EnergyFacts; race: number }) {
  const share = (value: number) => `${Math.min(100, (value / energy.allowed) * 100)}%`
  const spare = energy.spareLaps * energy.perLap
  return (
    <span className="planner-meter" role="meter" aria-label="Energy the race takes" aria-valuemin={0} aria-valuemax={energy.allowed} aria-valuenow={Math.round(race)}>
      <span style={{ width: share(race - spare) }} />
      <span className="spare" style={{ width: share(spare) }} />
    </span>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="planner-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** One choice of a property picker. */
type PickerOption<T> = { value: T; label: string }

/** A picker in a property row: the value and a chevron, opening its choices; a pick applies at once. */
function PropertyPicker<T>({ label, value, options, onPick }: { label: string; value: T; options: readonly PickerOption<T>[]; onPick: (value: T) => void }) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const current = options.find((option) => option.value === value)?.label ?? '—'
  const close = () => {
    setAnchor(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="property-picker"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`${label}: ${current}`}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setAnchor({ x: box.right - PICKER_WIDTH, y: box.bottom + 4 })
        }}
      >
        {current}
        <ChevronDown aria-hidden="true" />
      </button>
      {anchor && (
        <MenuLayer anchor={anchor} label={label} width={PICKER_WIDTH} onClose={close}>
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === value}
              className="menu-item"
              onClick={() => {
                close()
                if (option.value !== value) onPick(option.value)
              }}
            >
              <span className="menu-item-check">{option.value === value && <Check />}</span>
              <span className="menu-item-label">{option.label}</span>
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}

const PICKER_WIDTH = 180

/** The lengths the Length picker offers: the usual minutes, and a lap-based plan's own laps. */
function lengthOptions(plan: SessionPlan): PickerOption<string>[] {
  const minutes = lengthChoices(plan).map((value) => ({ value: `TimeBased:${value}`, label: minutesLabel(value) }))
  return plan.raceLengthFormat === 'LapBased' ? [{ value: `LapBased:${plan.raceLengthValue}`, label: formatRaceLength('LapBased', plan.raceLengthValue) }, ...minutes] : minutes
}

/**
 * The plan's properties beside its page, each a picker that applies at once (no Edit dialog,
 * nothing to save): race kind, length, qualifying, tank and energy rules, spare laps; car and track
 * are what the plan was made for and stay. Notes save when the field is left.
 */
function PlanProperties({ plan, marks, energy, onCommand }: { plan: SessionPlan; marks: CarMarks; energy: EnergyFacts | null; onCommand: (command: SprintCommand) => void }) {
  const update = (patch: Parameters<typeof buildPlanUpdate>[1]) => onCommand(buildPlanUpdate(plan.id, patch))
  const [notes, setNotes] = useState(plan.notes)
  useEffect(() => setNotes(plan.notes), [plan.notes])
  const made = formatDay(plan.createdAt)
  const meta = isDone(plan) && plan.endedAt ? `Made ${made} · finished ${formatDay(plan.endedAt)}` : `Made ${made} · follows the game`
  const kinds: PickerOption<PlanKind | null>[] = [...(plan.kind === null ? [{ value: null, label: raceKindLabel(plan) ?? 'Race' }] : []), ...PLAN_KINDS.map((kind) => ({ value: kind, label: KIND_LABELS[kind] }))]
  const energyShares = [...new Set([...ENERGY_SHARES, plan.virtualEnergyPercent])]

  return (
    <PropertyPanel label={`${plan.name} properties`} origin="Plan" title={plan.name} meta={meta}>
      <PropertyGroup title="Properties">
        <PropertyRow label="Race">
          <PropertyPicker label="Race" value={plan.kind} options={kinds} onPick={(kind) => kind !== null && update({ kind })} />
        </PropertyRow>
        <PropertyRow label="Car">{plan.car ? <CarName marks={marks} /> : '—'}</PropertyRow>
        <PropertyRow label="Track">{plan.track ? <TrackName track={plan.track} country={marks.country} /> : '—'}</PropertyRow>
        <PropertyRow label="Length">
          <PropertyPicker
            label="Length"
            value={`${plan.raceLengthFormat}:${plan.raceLengthValue}`}
            options={lengthOptions(plan)}
            onPick={(choice) => {
              const [format, value] = choice.split(':')
              update({ raceLengthFormat: format === 'LapBased' ? 'LapBased' : 'TimeBased', raceLengthValue: Number(value) })
            }}
          />
        </PropertyRow>
        <PropertyRow label="Qualifying">
          <PropertyPicker
            label="Qualifying"
            value={plan.qualifyingIncluded}
            options={[
              { value: true, label: 'In the plan' },
              { value: false, label: 'None' },
            ]}
            onPick={(qualifyingIncluded) => update({ qualifyingIncluded })}
          />
        </PropertyRow>
        <PropertyRow label="Setup">{plan.setupReferences.length > 0 ? plan.setupReferences.join(', ') : 'Any'}</PropertyRow>
        <PropertyRow label="Tank">
          <PropertyPicker label="Tank" value={plan.tankLimitLiters} options={tankChoices(plan).map((liters) => ({ value: liters, label: liters === null ? 'Full' : `${liters} l` }))} onPick={(tankLimitLiters) => update({ tankLimitLiters })} />
        </PropertyRow>
        {(energy !== null || plan.virtualEnergyPercent !== null) && (
          <PropertyRow label="Energy">
            <PropertyPicker
              label="Energy"
              value={plan.virtualEnergyPercent}
              options={energyShares.map((percent) => ({ value: percent, label: `${percent ?? 100} %` }))}
              onPick={(virtualEnergyPercent) => update({ virtualEnergyPercent })}
            />
          </PropertyRow>
        )}
        <PropertyRow label="Spare">
          <PropertyPicker label="Spare" value={plan.fuelReserveLaps} options={presetChoices(RESERVE_CHOICES, plan.fuelReserveLaps).map((laps) => ({ value: laps, label: reserveLabel(laps) }))} onPick={(fuelReserveLaps) => update({ fuelReserveLaps })} />
        </PropertyRow>
      </PropertyGroup>
      <PropertyGroup title="Notes">
        <textarea
          className="planner-notes"
          aria-label="Notes"
          rows={4}
          placeholder="What to remember for this race"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={() => notes !== plan.notes && update({ notes })}
        />
      </PropertyGroup>
    </PropertyPanel>
  )
}

/**
 * Picks a session's target from laps that were driven: a scope (practice, qualifying, …), then
 * its fastest, median or slowest lap, or any one of its laps. A pick applies at once (from the
 * next lap while tracking); there is no typed lap time.
 */
function TargetDialog({
  kind,
  groups,
  current,
  fromNextLap,
  onPick,
  onClear,
  onCancel,
}: {
  kind: SegmentKind
  groups: readonly PlanTargetScopeGroup[]
  current: PlanTarget | null
  fromNextLap: boolean
  onPick: (option: PlanTargetOption) => void
  onClear: () => void
  onCancel: () => void
}) {
  const initial = groups.findIndex((group) => current !== null && group.scope === current.scope && group.programType === (current.programType ?? null))
  const [scopeIndex, setScopeIndex] = useState(Math.max(0, initial))
  const [specific, setSpecific] = useState(current?.statistic === 'Custom')
  const group = groups[scopeIndex] ?? groups[0]

  // Short on purpose (the driver's call, 2026-12-06): what it is, which lap, the time.
  const row = (option: PlanTargetOption, label: string, sub: string | null) => {
    const picked = isPickedTarget(current, option)
    return (
      <button
        key={`${option.statistic}-${option.lapSessionId}-${option.lapNumber}`}
        type="button"
        className={picked ? 'planner-pick picked' : 'planner-pick'}
        aria-pressed={picked}
        title={option.statistic === 'CleanPace' ? CLEAN_PACE_NOTE : undefined}
        onClick={() => onPick(option)}
      >
        <span className="planner-pick-text">
          <span>{label}</span>
          {sub && <span className="planner-sub">{sub}</span>}
        </span>
        <span className="tabular planner-pick-time">{formatLapTime(option.lapTimeSeconds)}</span>
      </button>
    )
  }

  return (
    <ContentDialog
      title={`${kind} target`}
      className="planner-target-dialog"
      closeOnSmokeClick
      onCancel={onCancel}
      footer={
        <>
          {current && (
            <button type="button" className="button subtle planner-clear" onClick={onClear}>
              Clear target
            </button>
          )}
          <button type="button" className="button" onClick={onCancel} autoFocus>
            Cancel
          </button>
        </>
      }
    >
      {groups.length > 1 && (
        <div className="segmented planner-scopes" role="radiogroup" aria-label="Laps from">
          {groups.map((candidate, index) => (
            <button
              key={`${candidate.scope}-${candidate.programType ?? ''}`}
              type="button"
              role="radio"
              className="segmented-item"
              aria-checked={index === scopeIndex}
              onClick={() => {
                setScopeIndex(index)
                setSpecific(false)
              }}
            >
              {candidate.label}
            </button>
          ))}
        </div>
      )}
      {!group && <p className="muted">{kind === 'Qualifying' ? 'No laps with their line to pick from: drive a lap here first.' : 'No laps to pick from: drive or import laps here first.'}</p>}
      {group && (
        <div className="planner-picks">
          {group.options
            .filter((option) => option.statistic !== 'Custom')
            .map((option) => row(option, STATISTIC_LABELS[option.statistic], `Lap ${option.lapNumber}`))}
          {specific ? (
            <div className="planner-picks-laps">{group.laps.map((option) => row(option, `Lap ${option.lapNumber}`, null))}</div>
          ) : (
            <button type="button" className="planner-pick" onClick={() => setSpecific(true)}>
              <span className="planner-pick-text">
                <span>A specific lap…</span>
                <span className="planner-sub">
                  Any of {group.laps.length} {group.label.toLowerCase()} {group.laps.length === 1 ? 'lap' : 'laps'}
                </span>
              </span>
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
      <p className="muted planner-target-foot">{fromNextLap ? 'Applies from the next lap.' : 'Your dash measures against this lap.'}</p>
    </ContentDialog>
  )
}

// ── Dialogs ────────────────────────────────────────────────────────────────

function DismissGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
      <path d="M1 1l8 8M9 1 1 9" />
    </svg>
  )
}

/** Nothing detected: Quick plan asks for everything. */
const NOTHING_DETECTED: PlanDetection = { context: { game: '', car: '', track: '' }, raceLength: null, hasFuelHistory: false, missing: ['Context', 'RaceLength', 'Fuel'] }

/** Editing locks game/car/track, so it needs nothing recorded to pick from. */
const NO_CHOICES: PlanContextChoices = { prefill: { game: '', car: '', track: '' }, games: [], tracks: [], cars: [], byGame: [], detection: NOTHING_DETECTED, picker: { cars: [], tracks: [], recent: [] } }

/** How long the context may take before the dialog says it is loading, so a fast read never flashes. */
const CONTEXT_LOADING_DELAY_MS = 200

/**
 * New plan and the fuel calculator: fetch what the host detected, the car and track tiles and the
 * recorded choices first (a focused host endpoint — they come from every lap-history file, too much
 * for the polled state), then open the dialog on them, so its initial values are the detected car
 * and track. Detection is taken once, here: a tile never changes under the driver's cursor because
 * the game reported something meanwhile. A failed read still opens the dialog, with no tiles.
 */
function NewPlanDialog({
  kind,
  reserve,
  onClose,
  onSubmit,
}: {
  kind: 'create' | 'calculator'
  /** The planner's default reserve, which a new plan starts with. */
  reserve: number
  onClose: () => void
  /** Creates the plan; rejects with the host's reason, and the dialog stays open showing it. */
  onSubmit: (input: CreatePlanInput) => Promise<void>
}) {
  const [choices, setChoices] = useState<PlanContextChoices | null>(null)
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    let live = true
    const timer = setTimeout(() => setSlow(true), CONTEXT_LOADING_DELAY_MS)
    bridge
      .planContext()
      .then((loaded) => {
        if (live) setChoices(loaded)
      })
      .catch((error: unknown) => {
        console.error('Loading recorded cars and tracks failed', error)
        if (live) setChoices(NO_CHOICES)
      })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])

  if (choices) {
    return kind === 'calculator' ? (
      <FuelCalculatorDialog choices={choices} reserve={reserve} onClose={onClose} />
    ) : (
      <RacePlanDialog choices={choices} reserve={reserve} onClose={onClose} onSubmit={onSubmit} />
    )
  }
  if (!slow) return null
  return (
    <ContentDialog
      title={kind === 'calculator' ? 'Fuel calculator' : 'New plan'}
      onCancel={onClose}
      closeOnSmokeClick
      footer={
        <button type="button" className="button" onClick={onClose} autoFocus>
          Cancel
        </button>
      }
    >
      <p className="content-dialog-text muted" role="status">
        Loading recorded cars and tracks…
      </p>
    </ContentDialog>
  )
}

/**
 * New plan: the kind of race first (daily, weekly, special event, custom), then the car and track as
 * tiles (`PlanPicker`, the detected or last ones already picked), the race length as the kind's
 * usual lengths, the race's rules (a tank limit, the share of virtual energy) and the fuel: lap time
 * and fuel per lap filled from the driver's laps here and editable, and the reserve. The race's laps,
 * fuel and stints follow the inputs live — worked out by the host (`usePlanFuel`), never here. The
 * plan is named after its track and car by the host; a daily race is marked quick.
 */
function RacePlanDialog({
  choices,
  reserve,
  onClose,
  onSubmit,
}: {
  choices: PlanContextChoices
  reserve: number
  onClose: () => void
  onSubmit: (input: CreatePlanInput) => Promise<void>
}) {
  const { detection, picker } = choices
  const { saving, error, save } = usePlanSave(onSubmit)
  const [answers, setAnswers] = useState<NewPlanAnswers>(() =>
    withDetectedLength(newPlanAnswers('Daily', { ...detection.context, game: detection.context.game || PICKER_GAME }, reserve), detection.raceLength),
  )
  const set = (patch: Partial<NewPlanAnswers>) => setAnswers((current) => ({ ...current, ...patch }))
  const plan = newPlanInput(answers)
  const fuel = usePlanFuel(planFuelRequest(plan))
  usePrefillFigures(fuel, plan, setAnswers)
  const missing = plan.car.length === 0 || plan.track.length === 0

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!missing) void save(plan)
  }

  return (
    <ContentDialog
      title="New plan"
      className="planner-new-dialog"
      onSubmit={submit}
      onCancel={onClose}
      closeOnSmokeClick
      footer={
        <>
          <button type="submit" className="button primary" disabled={saving || missing}>
            Create plan
          </button>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      {error && <PlanSaveError title="Plan not created" message={error} />}

      <div className="planner-kinds" role="radiogroup" aria-label="Race">
        {KIND_TILES.map(({ kind, label, sub, icon: Icon }) => {
          const on = answers.kind === kind
          return (
            <button key={kind} type="button" role="radio" aria-checked={on} className={on ? 'planner-kind selected' : 'planner-kind'} onClick={() => setAnswers((current) => withKind(current, kind))}>
              <Icon size={18} aria-hidden="true" />
              <span className="planner-kind-label">{label}</span>
              <span className="planner-sub">{sub}</span>
              {on && <Check size={16} className="planner-tile-check planner-kind-check" aria-hidden="true" />}
            </button>
          )
        })}
      </div>

      <PlanPicker picker={picker} car={answers.car} track={answers.track} onPick={(pick) => set(pick)} />

      <RaceLengthField answers={answers} onChange={set} />

      <div className="planner-rules">
        <TankLimitField label="Tank limit" value={answers.tankLimit} onChange={(tankLimit) => set({ tankLimit })} />
        <EnergyShareField value={answers.energyPercent} onChange={(energyPercent) => set({ energyPercent })} />
      </div>

      <div className="planner-quick-figures">
        <FigureInput label="Lap time (s)" field={answers.lapTime} kind="lapTime" onChange={(lapTime) => set({ lapTime })} />
        <FigureInput label="Fuel per lap (L)" field={answers.fuelPerLap} kind="fuel" onChange={(fuelPerLap) => set({ fuelPerLap })} />
        <ReserveField value={answers.fuelReserveLaps} onChange={(fuelReserveLaps) => set({ fuelReserveLaps })} />
      </div>

      <PlanFuelResult plan={plan} preview={fuel?.preview ?? null} />
    </ContentDialog>
  )
}

/** The race length the fuel calculator opens on, in minutes. */
const CALCULATOR_START_MINUTES = 60

/** The game the tiles stand for when the game has not said: the one Sprint reads (host: `PlanPicker.DefaultGame`). */
const PICKER_GAME = 'LeMansUltimate'

const KIND_TILES: readonly { kind: PlanKind; label: string; sub: string; icon: LucideIcon }[] = [
  { kind: 'Daily', label: 'Daily race', sub: '15–60 min · one go', icon: Zap },
  { kind: 'Weekly', label: 'Weekly race', sub: '90 min · practise all week', icon: CalendarDays },
  { kind: 'Special', label: 'Special event', sub: 'Hours · a team, many stints', icon: Trophy },
  { kind: 'Custom', label: 'Custom', sub: 'Any race, your rules', icon: SlidersHorizontal },
]

/**
 * The race length: the kind's usual lengths as one click and the minutes beside them, editable; a
 * custom race picks by time or laps and takes any length.
 */
function RaceLengthField({ answers, onChange }: { answers: NewPlanAnswers; onChange: (patch: Partial<NewPlanAnswers>) => void }) {
  const lengths = answers.kind === 'Custom' ? null : KIND_LENGTHS[answers.kind]
  const format = answers.raceLengthFormat
  return (
    <div className="field">
      <span id="planner-length-label">Race length</span>
      <div className="planner-race-length">
        {lengths ? (
          <div className="segmented" role="radiogroup" aria-labelledby="planner-length-label">
            {lengths.map((minutes) => {
              const on = format === 'TimeBased' && Number(answers.raceLength) === minutes
              return (
                <button key={minutes} type="button" role="radio" aria-checked={on} className={on ? 'segmented-item active' : 'segmented-item'} onClick={() => onChange({ raceLengthFormat: 'TimeBased', raceLength: String(minutes) })}>
                  {minutesLabel(minutes)}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="segmented" role="radiogroup" aria-labelledby="planner-length-label">
            {(['TimeBased', 'LapBased'] as const).map((option) => (
              <button key={option} type="button" role="radio" aria-checked={format === option} className={format === option ? 'segmented-item active' : 'segmented-item'} onClick={() => onChange({ raceLengthFormat: option })}>
                {option === 'TimeBased' ? 'Time' : 'Laps'}
              </button>
            ))}
          </div>
        )}
        <span className="planner-unit-input">
          <input
            type="number"
            min={0}
            max={maxRaceLength(format)}
            value={answers.raceLength}
            onChange={(event) => onChange({ raceLength: event.target.value })}
            aria-label={`Race length in ${raceLengthUnit(format)}`}
          />
          <span className="muted">{raceLengthUnit(format)}</span>
        </span>
      </div>
    </div>
  )
}

/**
 * A race's tank limit in litres, empty for none ("Full"): it holds the car's tank down, never raises
 * it, and stands in for a tank Sprint does not know yet (`RaceFuelEstimate`).
 */
function TankLimitField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="planner-unit-input">
        <input type="number" min={1} max={PLAN_LIMITS.maxTankLimitLiters} step="any" value={value} placeholder="Full" onChange={(event) => onChange(event.target.value)} />
        <span className="muted">L</span>
      </span>
    </label>
  )
}

/** The share of virtual energy the race allows, as LMU's races set it: the full charge, 75 % or 70 %. */
function EnergyShareField({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  return (
    <div className="field">
      <span id="planner-energy-label">Virtual energy</span>
      <div className="segmented" role="radiogroup" aria-labelledby="planner-energy-label">
        {ENERGY_SHARES.map((share) => (
          <button key={share ?? 'full'} type="button" role="radio" aria-checked={value === share} className={value === share ? 'segmented-item active' : 'segmented-item'} onClick={() => onChange(share)}>
            {share === null ? '100 %' : `${share} %`}
          </button>
        ))}
      </div>
    </div>
  )
}

function ReserveField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <label className="field">
      <span>Reserve</span>
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {presetChoices(RESERVE_CHOICES, value).map((laps) => (
          <option key={laps} value={laps}>
            {reserveLabel(laps)}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * The fuel calculator on its own: a race's length, lap time, fuel per lap, reserve, tank limit and
 * energy share in, its laps, fuel and stints out, and nothing saved. The lap time and fuel per lap
 * fill from the driver's laps with the car at the track the game reports (or the last ones); without
 * those it takes what is typed.
 */
function FuelCalculatorDialog({ choices, reserve, onClose }: { choices: PlanContextChoices; reserve: number; onClose: () => void }) {
  const { detection } = choices
  // An hour's race to start from, so the answer shows at once.
  const [answers, setAnswers] = useState<NewPlanAnswers>(() =>
    withDetectedLength({ ...newPlanAnswers('Custom', detection.context, reserve), raceLength: String(CALCULATOR_START_MINUTES) }, detection.raceLength),
  )
  const set = (patch: Partial<NewPlanAnswers>) => setAnswers((current) => ({ ...current, ...patch }))
  const plan = newPlanInput(answers)
  const fuel = usePlanFuel(planFuelRequest(plan))
  usePrefillFigures(fuel, plan, setAnswers)
  // As the tiles name them: "Porsche 963 at Spa-Francorchamps".
  const carShown = choices.picker.cars.find((option) => option.name === detection.context.car)?.marks.car ?? detection.context.car
  const trackShown = choices.picker.tracks.find((option) => option.track === detection.context.track)?.circuit ?? detection.context.track
  const context = detection.context.car && detection.context.track ? { car: carShown, track: trackShown } : null

  return (
    <ContentDialog
      title="Fuel calculator"
      onCancel={onClose}
      closeOnSmokeClick
      footer={
        <button type="button" className="button" onClick={onClose} autoFocus>
          Close
        </button>
      }
    >
      <p className="content-dialog-text muted">{context ? `Filled from your laps in ${context.car} at ${context.track}.` : 'Type your lap time and fuel per lap.'} Nothing is saved.</p>
      <RaceLengthField answers={answers} onChange={set} />
      <div className="planner-rules">
        <TankLimitField label="Tank limit" value={answers.tankLimit} onChange={(tankLimit) => set({ tankLimit })} />
        <EnergyShareField value={answers.energyPercent} onChange={(energyPercent) => set({ energyPercent })} />
      </div>
      <div className="planner-quick-figures">
        <FigureInput label="Lap time (s)" field={answers.lapTime} kind="lapTime" onChange={(lapTime) => set({ lapTime })} />
        <FigureInput label="Fuel per lap (L)" field={answers.fuelPerLap} kind="fuel" onChange={(fuelPerLap) => set({ fuelPerLap })} />
        <ReserveField value={answers.fuelReserveLaps} onChange={(fuelReserveLaps) => set({ fuelReserveLaps })} />
      </div>
      <PlanFuelResult plan={plan} preview={fuel?.preview ?? null} />
    </ContentDialog>
  )
}

/**
 * The calculator's result under a dialog's inputs: the race's laps, its fuel with the reserve,
 * and that fuel per stint once the tank (or the energy) is known — the host's answer, or what it
 * still needs. Where the car's virtual energy ends a stint before its fuel, it says so.
 */
function PlanFuelResult({ plan, preview }: { plan: CreatePlanInput; preview: PlanFuelPreview | null }) {
  const estimate = preview?.outcome === 'ready' ? preview.estimate : null
  const gap = estimate ? fuelGap(plan, estimate) : null
  return (
    <dl className="planner-facts planner-quick-result" aria-label="Race fuel" aria-live="polite">
      <Fact label="Laps">{estimate?.laps != null ? (plan.raceLengthFormat === 'TimeBased' ? `≈${estimate.laps}` : estimate.laps) : '—'}</Fact>
      <Fact label="Fuel for the race">
        {estimate?.totalLiters != null ? (
          <>
            ≈{Math.ceil(estimate.totalLiters)} L<span className="planner-sub">{reserveNote(estimate.reserveLaps)}</span>
          </>
        ) : (
          <>
            —
            {preview?.outcome === 'invalid' ? <span className="planner-sub field-error">{preview.error}</span> : gap && <span className="planner-sub">{gap}</span>}
          </>
        )}
      </Fact>
      {estimate?.totalLiters != null && (
        <Fact label="Per stint">
          {estimate.stints ? (
            <>
              {stintsLabel(estimate.stints.liters)}
              <span className="planner-sub">{stintNote(estimate.stints)}</span>
            </>
          ) : (
            <span className="muted">Needs the tank size, from a lap in this car or a tank limit</span>
          )}
        </Fact>
      )}
    </dl>
  )
}

/**
 * A plan dialog's lap time or fuel per lap: what the driver's laps filled in, named under it ("From
 * your 11 laps", the lap time also read as m:ss.d), until the driver types — then it is theirs. Emptied
 * (or 0) it falls back to the laps: the note says so at once, and the value shows again on leaving it.
 */
function FigureInput({
  label,
  field,
  kind,
  onChange,
}: {
  label: string
  field: FigureField
  kind: 'lapTime' | 'fuel'
  onChange: (field: FigureField) => void
}) {
  const value = figureValue(field)
  const hint = [kind === 'lapTime' && value !== null ? formatLapTime(value) : null, figureNote(field)].filter((part): part is string => part !== null).join(' · ')
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min={kind === 'lapTime' ? PLAN_LIMITS.minLapTimeSeconds : 0}
        max={kind === 'lapTime' ? PLAN_LIMITS.maxLapTimeSeconds : PLAN_LIMITS.maxFuelPerLapLiters}
        step="any"
        value={figureText(field)}
        onChange={(event) => onChange(typedFigure(field, event.target.value))}
        onBlur={() => {
          const settled = settledFigure(field)
          if (settled !== field) onChange(settled)
        }}
        placeholder={figurePlaceholder(field)}
      />
      {hint && <span className="field-hint tabular">{hint}</span>}
    </label>
  )
}

/** How long the calculator waits after the inputs last changed before asking: typing a figure is several changes. */
const FUEL_ESTIMATE_DELAY_MS = 250

type PlanFuelAnswer = { request: PlanFuelRequest; preview: PlanFuelPreview }

/**
 * The host's fuel calculator for `request` (`POST /api/planner/fuel-estimate`): asked at once, then a
 * moment after the request last changed, keeping only the latest answer. The previous answer stays
 * while the next is on its way, so the dialog does not flicker. Null until the first answer.
 */
function usePlanFuel(request: PlanFuelRequest): PlanFuelAnswer | null {
  const key = JSON.stringify(request)
  const [answer, setAnswer] = useState<PlanFuelAnswer | null>(null)
  useEffect(() => {
    let live = true
    const timer = setTimeout(
      () => {
        void bridge.planFuelEstimate(request).then((preview) => {
          if (live) setAnswer({ request, preview })
        })
      },
      answer === null ? 0 : FUEL_ESTIMATE_DELAY_MS,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
    // Keyed on the request's content: a new object asking the same is the same question.
  }, [key])
  return answer
}

/**
 * Fills a dialog's lap time and fuel per lap from the driver's laps whenever an answer arrives for
 * the car and track the dialog names now (`prefillFigures`): never over a typed value, and never
 * from an answer about a car or track the driver has since changed. A refused answer still carries
 * the history; one that failed drops laps of a car or track the dialog no longer names.
 */
function usePrefillFigures<T extends PlanFigures>(
  fuel: PlanFuelAnswer | null,
  context: PlanContextNames,
  update: (apply: (current: T) => T) => void,
) {
  useEffect(() => {
    if (!fuel || !sameContext(fuel.request, context)) return
    const history = fuel.preview.outcome === 'failed' ? null : fuel.preview.history
    update((current) => prefillFigures(current, context, history))
    // Only a new answer fills; the context is read as it stands when that answer arrives.
  }, [fuel])
}

/**
 * A plan dialog's save: the dialog stays open until the host accepts the plan (the parent closes
 * it then) and shows the host's reason when it refuses, so nothing typed is lost.
 */
function usePlanSave(onSubmit: (input: CreatePlanInput) => Promise<void>) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (input: CreatePlanInput) => {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await onSubmit(input)
    } catch (failure) {
      setError(commandErrorMessage(failure, 'The plan could not be saved.'))
      setSaving(false)
    }
  }
  return { saving, error, save }
}

/** Why the host refused a plan dialog's save, above its fields. */
function PlanSaveError({ title, message }: { title: string; message: string }) {
  return (
    <div className="infobar error" role="alert">
      <span className="infobar-icon">!</span>
      <strong className="infobar-title">{title}</strong>
      <span className="infobar-message">{message}</span>
    </div>
  )
}

/** Reads a `<select>`'s value back as a fuel history choice. */
const fuelHistoryChoice = (value: string): FuelHistoryChoice => (value === 'MatchingSessionType' ? 'MatchingSessionType' : 'AllValidLaps')

/**
 * The planner's own defaults (#103), behind the gear in its header: a feature owns its defaults.
 * Each change applies at once through `planner.settings`, so the dialog only closes. Defaults seed
 * new plans; a plan's own reserve stays its own.
 */
function PlannerSettingsDialog({ settings, onChange, onClose }: { settings: PlannerSettings; onChange: (patch: Partial<PlannerSettings>) => void; onClose: () => void }) {
  const reserves = presetChoices(RESERVE_CHOICES, settings.fuelReserveLaps)
  return (
    <ContentDialog
      title="Plan settings"
      className="planner-settings-dialog"
      closeOnSmokeClick
      onCancel={onClose}
      footer={
        <button type="button" className="button" onClick={onClose} autoFocus>
          Close
        </button>
      }
    >
      <div className="planner-settings">
        <ListRow id="planner-settings-reserve" label="Fuel reserve" detail="What a new plan carries on top of the race. Each plan can change its own.">
          {(labels) => (
            <select {...labels} value={settings.fuelReserveLaps} onChange={(event) => onChange({ fuelReserveLaps: Number(event.target.value) })}>
              {reserves.map((laps) => (
                <option key={laps} value={laps}>
                  {reserveLabel(laps)}
                </option>
              ))}
            </select>
          )}
        </ListRow>
        <ListRow id="planner-settings-history" label="Fuel and lap time from" detail="Your laps with the plan’s car at its track.">
          {(labels) => (
            <select {...labels} value={settings.fuelHistorySource} onChange={(event) => onChange({ fuelHistorySource: fuelHistoryChoice(event.target.value) })}>
              <option value="AllValidLaps">All valid laps</option>
              <option value="MatchingSessionType">Race laps only</option>
            </select>
          )}
        </ListRow>
        <ListRow id="planner-settings-mismatch" label="Warn about the race format" detail="When the game runs the race by laps and the plan by time, or the other way round.">
          {(labels) => <Switch {...labels} checked={settings.warnOnRaceFormatMismatch} onChange={(next) => onChange({ warnOnRaceFormatMismatch: next })} />}
        </ListRow>
      </div>
    </ContentDialog>
  )
}
