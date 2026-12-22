import { useEffect, useRef, useState } from 'react'
import { Cpu, Plus } from 'lucide-react'
import { dashAlertDefaults, type DashAlertSettings } from '@sprint/dashboard'
import type { ButtonState, DashMode, MultiDial, SprintCommand, SprintState } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { Explorer, ExplorerGroup, ExplorerRow, ExplorerSearch } from '../shell/Explorer'
import { PageHeader } from '../shell/PageHeader'
import { stepKey, useFolds, usePageList } from '../shell/pageList'
import { SkeletonBar, SkeletonBox, SkeletonPage } from '../shell/Skeleton'
import { deviceGroups, deviceHasScreen, deviceImageKey, deviceSummary, findScreen, foundEntries, parseCatalog, parseDashOptions, parseDevices, parseScreens, toRecordArray } from './DevicesDomain'
import type { CatalogEntry, DashOption, Device, ScreenOutput } from './DevicesDomain'
import { DeviceDetail } from './DeviceDetail'
import { DeviceImage } from './DeviceImage'
import { DeviceStatusLabel } from './DevicesStatus'
import { DevicesAddDialog } from './DevicesAddDialog'
import './DevicesView.css'

type LoadedState = {
  devices: Device[]
  catalog: CatalogEntry[]
  /** Plugged in and not added yet, once per device. */
  found: CatalogEntry[]
  dashOptions: DashOption[]
  screens: ScreenOutput[]
  dials: MultiDial[]
  /** The driver's own dash modes, which a dial position can switch on. */
  dashModes: DashMode[]
  buttons: ButtonState
  /** The app-wide `dial_change` alert: how a multi-dial's popup looks. */
  dialPopup: DashAlertSettings
}

const toLoadedState = (sprint: SprintState): LoadedState => {
  const catalog = parseCatalog(toRecordArray(sprint.catalog))
  return {
    devices: parseDevices(sprint.devices),
    catalog,
    found: foundEntries(sprint.foundDevices, catalog),
    dashOptions: parseDashOptions(sprint.dashLayouts),
    screens: parseScreens(sprint.screens),
    dials: sprint.multiDials,
    dashModes: sprint.dashModes,
    buttons: sprint.buttons,
    dialPopup: sprint.dashAlerts.find((alert) => alert.type === 'dial_change') ?? dashAlertDefaults.find((alert) => alert.type === 'dial_change') ?? dashAlertDefaults[0],
  }
}

/**
 * Devices: no overview. The sidebar lists the devices themselves, Wheels then Screens, each with
 * its picture and status, under a search and + (Add device); the page is the picked device's own
 * (DeviceDetail.tsx). It opens on the first device; with none, an empty state offers Add device.
 */
export function DevicesView({
  runtime,
  send,
  focusDeviceId,
}: {
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  /** A device to open on mount (Home's device row), applied once — see the effect below. */
  focusDeviceId?: string
}) {
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [showCatalog, setShowCatalog] = useState(false)
  const folds = useFolds()
  const state = runtime.kind === 'ready' ? toLoadedState(runtime.sprint) : null

  // The sidebar as shown: the search's groups, folded groups without their rows. The picked
  // device is the one picked, else the first in the sidebar's order, whatever the search shows.
  const groups = state ? deviceGroups(state.devices, query) : []
  const ordered = state ? deviceGroups(state.devices, '').flatMap((group) => group.devices) : []
  const shown = ordered.find((device) => device.id === pickedId) ?? ordered[0] ?? null
  const shownIds = groups.filter((group) => !folds.folded.has(group.kind)).flatMap((group) => group.devices.map((device) => device.id))
  const shownGroup = groups.find((group) => group.devices.some((device) => device.id === shown?.id))
  usePageList(
    {
      move: shownIds.length > 0 ? (step) => setPickedId(stepKey(shownIds, shown?.id ?? null, step)) : null,
      // The picked device's page is already open beside the sidebar.
      open: null,
      fold: shownGroup ? () => folds.toggle(shownGroup.kind) : null,
    },
    '.devices-side-row.selected',
  )

  // `focusDeviceId` only ever names a live device for one render (the shell clears it right
  // after handing it off — see App.tsx), so this picks the device once; a request for a device
  // that no longer exists is ignored.
  useEffect(() => {
    if (focusDeviceId && state?.devices.some((device) => device.id === focusDeviceId)) setPickedId(focusDeviceId)
  }, [focusDeviceId, state])

  // Set right before a successful add; the effect below watches for a device id it does not
  // recognize and picks it once the poll loop delivers the updated list (the command response
  // carries no id of its own — see DevicesDomain.ts's `buildAddCustomDevice` comment).
  const pendingAddIds = useRef<Set<string> | null>(null)

  useEffect(() => {
    const pending = pendingAddIds.current
    if (!pending || state === null) return
    const added = state.devices.find((device) => !pending.has(device.id))
    if (added) {
      pendingAddIds.current = null
      setPickedId(added.id)
    }
  }, [runtime, state])

  if (state === null) {
    return (
      <SkeletonPage className="device-detail">
        <Explorer label="Devices">{null}</Explorer>
        <PageHeader title="Devices" />
        <header className="device-head">
          <SkeletonBox width="200px" height="120px" />
          <div className="device-head-text skeleton-stack">
            <SkeletonBar width="240px" size="title" />
            <SkeletonBar width="160px" />
          </div>
        </header>
      </SkeletonPage>
    )
  }

  const addDevice = async (command: SprintCommand) => {
    const idsBefore = new Set(state.devices.map((device) => device.id))
    await send(command)
    pendingAddIds.current = idsBefore
    setShowCatalog(false)
  }

  const openCatalog = () => setShowCatalog(true)

  return (
    <>
      <Explorer
        label="Devices"
        actions={
          <button type="button" className="icon-button" aria-label="Add device" title="Add device" onClick={openCatalog}>
            <Plus size={16} />
          </button>
        }
      >
        {state.devices.length > 0 && <ExplorerSearch placeholder="Search devices" value={query} onChange={setQuery} />}
        {groups.map((group) => (
          <ExplorerGroup
            key={group.kind}
            title={group.title}
            meta={group.devices.length}
            fold={{ folded: folds.folded.has(group.kind), onToggle: () => folds.toggle(group.kind) }}
          >
            {group.devices.map((device) => {
              const screen = findScreen(state.screens, device.id)
              return (
                <ExplorerRow
                  key={device.id}
                  className="devices-side-row"
                  lead={<DeviceImage image={deviceImageKey(device, state.catalog)} dim={isDimmed(device, screen)} className="devices-side-image" />}
                  title={device.name}
                  detail={<DeviceStatus device={device} screen={screen} />}
                  selected={device.id === shown?.id}
                  onClick={() => setPickedId(device.id)}
                />
              )
            })}
          </ExplorerGroup>
        ))}
        {query !== '' && groups.length === 0 && <p className="explorer-none">No devices match.</p>}
      </Explorer>

      {shown ? (
        <DeviceDetail
          key={shown.id}
          device={shown}
          image={deviceImageKey(shown, state.catalog)}
          dashOptions={state.dashOptions}
          screen={findScreen(state.screens, shown.id)}
          dial={state.dials.find((dial) => dial.deviceId === shown.id) ?? null}
          dashModes={state.dashModes}
          dialPopup={state.dialPopup}
          buttons={state.buttons.functions[shown.id] ?? []}
          listening={state.buttons.listening?.deviceId === shown.id ? state.buttons.listening.command : null}
          send={send}
          onBack={() => setPickedId(null)}
        />
      ) : (
        <div className="devices">
          <PageHeader title="Devices" />
          <div className="empty-state">
            <Cpu size={28} strokeWidth={1.5} />
            <h2>No devices yet</h2>
            <p>Add your wheel or screen to put a dash on it.</p>
            <button type="button" className="button primary" onClick={openCatalog}>
              <Plus /> Add device
            </button>
          </div>
        </div>
      )}

      {showCatalog && (
        <DevicesAddDialog
          catalog={state.catalog}
          found={state.found}
          onClose={() => setShowCatalog(false)}
          onAdd={(entry) => {
            // Catalog entries are always valid ids from live state; a rejection here has no
            // dedicated error UI, so the dialog just stays open with nothing added.
            void addDevice({ type: 'devices.add', catalogId: entry.id }).catch(() => undefined)
          }}
          onAddCustom={addDevice}
        />
      )}
    </>
  )
}

/** Dimmed when it should be showing something and is not: turned off, or a screen that is not connected. */
const isDimmed = (device: Device, screen: ScreenOutput | undefined): boolean =>
  device.disabled || (deviceHasScreen(device) && screen?.hardware?.status.isConnected !== true)

/** The line under a device's name: its status, or for one with buttons only, Off or what it is. */
function DeviceStatus({ device, screen }: { device: Device; screen: ScreenOutput | undefined }) {
  if (deviceHasScreen(device)) return <DeviceStatusLabel device={device} screen={screen} />
  return <span className="muted">{device.disabled ? 'Off' : deviceSummary(device)}</span>
}
