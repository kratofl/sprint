import type { AppView, SprintCommand, UpdateStatus } from '../bridge'
import type { RuntimeState } from './runtime'
import { HomeView } from '../views/HomeView'
import { SessionPlannerView } from '../views/SessionPlannerView'
import { AnalysisView } from '../views/AnalysisView'
import { DashesView } from '../views/DashesView'
import { DevicesView } from '../views/DevicesView'
import { SetupsView } from '../views/SetupsView'
import { RaceEngineerView } from '../views/RaceEngineerView'
import { SettingsView } from '../views/SettingsView'
import { HelpView } from '../views/HelpView'

/**
 * A navigation intent that also names the specific item to open, so a Home
 * row (plan, device, recorded session) can jump straight into
 * that item instead of just switching pages. The id can only accompany the
 * view it belongs to — mirrors `AppView`, but only the views with an
 * item-level destination carry an (optional) id.
 */
export type NavigationTarget =
  | { view: 'Home' }
  | { view: 'SessionPlanner'; planId?: string }
  | { view: 'SessionPlanner'; dialog: 'create' | 'calculator' }
  | { view: 'Analysis'; sessionId?: string }
  | { view: 'Analysis'; weekendOf: string }
  | { view: 'Analysis'; importLap: true }
  | { view: 'Analysis'; droppedLap: File }
  | { view: 'Dashes'; dashId?: string }
  | { view: 'Dashes'; newDash: true }
  | { view: 'Devices'; deviceId?: string }
  | { view: 'Setups'; importSetups?: true }
  | { view: 'Setups'; droppedSetups: readonly File[] }
  | { view: 'RaceEngineer' }
  | { view: 'Settings' }
  | { view: 'Help'; section?: 'shortcuts' }

// Views render state and raise intent: `send` for native-host commands,
// `onNavigate` for switching the shell's own view state. None of them fetch
// or hold business logic of their own. `focus` carries at most one pending
// item-open request, scoped to whichever view it names; the shell clears it
// once handed off (see App.tsx), so it is only ever consumed by the view it
// targets, once. `onImportResults` opens the shell-owned results import dialog; it is absent
// when the game has no results archive, and the pages then show no import action.
export function ViewRouter({
  view,
  focus,
  runtime,
  send,
  onNavigate,
  onOpenItem,
  onImportResults,
  onSetUpCloud,
  updateStatus,
  onCheckUpdates,
  onHudSettings,
}: {
  view: AppView
  focus: NavigationTarget | null
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  onNavigate: (view: AppView) => void
  onOpenItem: (target: NavigationTarget) => void
  onImportResults?: () => void
  /** Opens the Sprint web setup (Settings' "Set up Sprint web"). */
  onSetUpCloud: () => void
  /** Where the self-update stands (App.tsx follows it), for Settings. */
  updateStatus: UpdateStatus
  /** The driver's own update check: it answers with a toast whatever it finds (App.tsx). */
  onCheckUpdates: () => void
  /** Opens Tools › HUD settings… (the Overview's Drive against a lap). */
  onHudSettings: () => void
}) {
  switch (view) {
    case 'Home':
      return <HomeView runtime={runtime} onNavigate={onNavigate} onOpenItem={onOpenItem} onImportResults={onImportResults} onHudSettings={onHudSettings} />
    case 'SessionPlanner':
      return (
        <SessionPlannerView
          runtime={runtime}
          send={send}
          focusPlanId={focus?.view === 'SessionPlanner' && 'planId' in focus ? focus.planId : undefined}
          openDialog={focus?.view === 'SessionPlanner' && 'dialog' in focus ? focus.dialog : undefined}
          onOpenItem={onOpenItem}
        />
      )
    case 'Analysis':
      return (
        <AnalysisView
          runtime={runtime}
          send={send}
          focusSessionId={focus?.view === 'Analysis' && 'sessionId' in focus ? focus.sessionId : undefined}
          weekendOf={focus?.view === 'Analysis' && 'weekendOf' in focus ? focus.weekendOf : undefined}
          openLapImport={focus?.view === 'Analysis' && 'importLap' in focus}
          droppedLap={focus?.view === 'Analysis' && 'droppedLap' in focus ? focus.droppedLap : undefined}
          onImportResults={onImportResults}
        />
      )
    case 'Dashes':
      return (
        <DashesView
          runtime={runtime}
          send={send}
          focusDashId={focus?.view === 'Dashes' && 'dashId' in focus ? focus.dashId : undefined}
          openNewDash={focus?.view === 'Dashes' && 'newDash' in focus}
        />
      )
    case 'Devices':
      return <DevicesView runtime={runtime} send={send} focusDeviceId={focus?.view === 'Devices' ? focus.deviceId : undefined} />
    case 'Setups':
      return (
        <SetupsView
          send={send}
          revision={runtime.kind === 'ready' ? runtime.sprint.setupsRevision : 0}
          openImport={focus?.view === 'Setups' && 'importSetups' in focus}
          dropped={focus?.view === 'Setups' && 'droppedSetups' in focus ? focus.droppedSetups : undefined}
        />
      )
    case 'RaceEngineer':
      return <RaceEngineerView runtime={runtime} send={send} />
    case 'Settings':
      return <SettingsView runtime={runtime} send={send} onSetUpCloud={onSetUpCloud} updateStatus={updateStatus} onCheckUpdates={onCheckUpdates} />
    case 'Help':
      return <HelpView runtime={runtime} send={send} section={focus?.view === 'Help' ? focus.section : undefined} onNavigate={onNavigate} onOpenItem={onOpenItem} />
  }
}
