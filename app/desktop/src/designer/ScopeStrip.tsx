import { useEffect, useRef, useState } from 'react'
import { Car, Check, ChevronDown, ChevronRight, Gamepad2, Monitor, RotateCcw, Tags, type LucideIcon } from 'lucide-react'
import type { DashLayout } from '@sprint/dashboard'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { gameName } from '../views/AnalysisBrowseDomain'
import { DASH_RULE_CLASSES, type Device, type DeviceDashRule } from '../views/DevicesDomain'
import { carClassOf, isPointable, placeName, placesOf, scopeName, shownDash, type DashScope } from './dashScope'
import { changeCount } from './variantChanges'
import { dropVariant, isDashItself, ownVariant, shownVariant } from './variants'

/** One choice of a level; `own`: picking it lands on a scope with a version of its own. */
type PickOption = { value: string; label: string; own: boolean }

/**
 * A level of the path: its icon, the picked choice and a chevron. It opens the app's dropdown
 * (`.menu-flyout`), the picked choice ticked and focused, "Own version" beside the choices that
 * have one; Up/Down and Enter pick, Escape closes.
 */
function Pick({ icon: Icon, label, value, options, onChange }: {
  icon: LucideIcon
  label: string
  value: string
  options: readonly PickOption[]
  onChange: (value: string) => void
}) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const picked = useRef<HTMLButtonElement>(null)
  // The menu focuses its first item as it opens (its own effect runs first); the picked one takes it from there.
  useEffect(() => {
    if (anchor) picked.current?.focus()
  }, [anchor])
  const shown = options.find((option) => option.value === value)?.label ?? value
  const close = (): void => {
    setAnchor(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="designer-scope-pick"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`${label}: ${shown}`}
        title={label}
        onClick={() => {
          const box = button.current?.getBoundingClientRect()
          if (box) setAnchor({ x: box.left, y: box.bottom + 4 })
        }}
      >
        <Icon size={15} aria-hidden="true" />
        <span className="designer-scope-pick-text">{shown}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {anchor && (
        <MenuLayer anchor={anchor} label={label} width={260} onClose={close}>
          {options.map((option) => (
            <button
              key={option.value}
              ref={option.value === value ? picked : undefined}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === value}
              className="menu-item"
              onClick={() => {
                close()
                if (option.value !== value) onChange(option.value)
              }}
            >
              <span className="menu-item-check">{option.value === value && <Check />}</span>
              <span className="menu-item-label">{option.label}</span>
              {option.own && <span className="menu-item-count">Own version</span>}
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}

const ALL = ''

/** What the scope shows without a version of its own, by name: a broader scope's version, else the dash itself. */
export function inheritedName(dash: DashLayout, scope: DashScope, devices: readonly Device[]): string {
  const inherited = shownVariant(ownVariant(dash, scope) ? dropVariant(dash, scope) : dash, scope)
  return inherited
    ? scopeName({ device: inherited.scope.device ?? null, game: inherited.scope.game ?? null, carClass: inherited.scope.carClass ?? null, car: inherited.scope.car ?? null }, devices)
    : dash.name
}

/**
 * The designer's title bar: Device › Game › Class › Car, which version of the dash the sections
 * edit (variants.ts). The window is the dash, so there is no dash picker. Nothing picked is the
 * dash itself. A scope with a version of its own counts what it changes of what it inherits and can
 * reset to it (`onDropVariant`); one without says what it shows instead ("Same as …"), and the
 * first edit there makes its own. Where
 * the wheel shows another dash in that scope (the device's dash rules), "Use here" makes it show
 * this one (`onPoint`).
 */
export function ScopeStrip({
  scope,
  dash,
  layouts,
  devices,
  allDevices,
  games,
  cars,
  onScope,
  onPoint,
  onDropVariant,
}: {
  scope: DashScope
  /** The dash this window edits, with its variants. */
  dash: DashLayout
  layouts: readonly DashLayout[]
  /** The screens a dash can show on. */
  devices: readonly Device[]
  /** The rules for every device. */
  allDevices: readonly DeviceDashRule[]
  /** The games and cars Sprint has recorded (the planner's `planContext`). */
  games: readonly string[]
  cars: readonly string[]
  onScope: (scope: DashScope) => void
  onPoint: () => void
  onDropVariant: () => void
}) {
  const exists = (id: string): boolean => layouts.some((layout) => layout.id === id)
  const onWheel = shownDash(scope, devices, allDevices, exists)
  const own = ownVariant(dash, scope)
  const unique = (values: readonly string[]): string[] => [...new Map(values.filter((value) => value.trim() !== '').map((value) => [value.toLowerCase(), value])).values()]
  const ruleValues = (kind: DeviceDashRule['kind']): string[] => [...devices.flatMap((device) => device.dashRules), ...allDevices].filter((rule) => rule.kind === kind).map((rule) => rule.value)
  const gameOptions = unique([...games, ...ruleValues('game'), ...(scope.game ? [scope.game] : [])])
  const carOptions = unique([...cars, ...ruleValues('car'), ...(scope.car ? [scope.car] : [])])
    .filter((car) => scope.carClass === null || carClassOf(car) === scope.carClass)
    .sort((a, b) => a.localeCompare(b))

  // The scope each level's choice leads to.
  const atDevice = (value: string): DashScope => ({ ...scope, device: value === ALL ? null : value })
  const atGame = (value: string): DashScope => ({ ...scope, game: value === ALL ? null : value })
  const atClass = (value: string): DashScope => {
    const carClass = value === ALL ? null : value
    // A car always names its class (the wheel reads the class from the car), so a class it is not in, or none, lets it go.
    const car = scope.car !== null && (carClass === null || carClassOf(scope.car) !== carClass) ? null : scope.car
    return { ...scope, carClass, car }
  }
  const atCar = (value: string): DashScope => ({ ...scope, car: value === ALL ? null : value, carClass: value === ALL ? scope.carClass : (carClassOf(value) ?? scope.carClass) })
  const choices = (all: string, values: ReadonlyArray<{ value: string; label: string }>, at: (value: string) => DashScope): PickOption[] =>
    [{ value: ALL, label: all }, ...values].map((option) => ({ ...option, own: ownVariant(dash, at(option.value)) !== null }))
  // The wheel shows another dash in this scope (its device's dash rules): "Use here" points the scope at this one.
  const elsewhere = isPointable(scope) && onWheel !== null && onWheel.dashId !== dash.id
  const from = inheritedName(dash, scope, devices)
  const changes = own ? changeCount(own.changes) : 0

  return (
    <div className="designer-scope" role="group" aria-label="Where this dash is used">
      <Pick
        icon={Monitor}
        label="Device"
        value={scope.device ?? ALL}
        options={choices('All devices', devices.map((device) => ({ value: device.id, label: device.name })), atDevice)}
        onChange={(value) => onScope(atDevice(value))}
      />
      <ChevronRight size={14} className="designer-scope-sep" aria-hidden="true" />
      <Pick
        icon={Gamepad2}
        label="Game"
        value={scope.game ?? ALL}
        options={choices('All games', gameOptions.map((game) => ({ value: game, label: gameName(game) })), atGame)}
        onChange={(value) => onScope(atGame(value))}
      />
      <ChevronRight size={14} className="designer-scope-sep" aria-hidden="true" />
      <Pick
        icon={Tags}
        label="Class"
        value={scope.carClass ?? ALL}
        options={choices('All classes', DASH_RULE_CLASSES.map((name) => ({ value: name, label: name })), atClass)}
        onChange={(value) => onScope(atClass(value))}
      />
      <ChevronRight size={14} className="designer-scope-sep" aria-hidden="true" />
      <Pick
        icon={Car}
        label="Car"
        value={scope.car ?? ALL}
        options={choices('All cars', carOptions.map((car) => ({ value: car, label: car })), atCar)}
        onChange={(value) => onScope(atCar(value))}
      />
      {!isDashItself(scope) &&
        (own ? (
          <span className="designer-scope-note designer-scope-changes">
            <span className="muted">{`${scopeName(scope, devices)} version · ${changes} ${changes === 1 ? 'change' : 'changes'} from ${from}`}</span>
            <button type="button" className="icon-button" aria-label={`Reset to ${from}`} title={`Reset to ${from}: drop this version, the scope shows the same as ${from} again`} onClick={onDropVariant}>
              <RotateCcw size={16} />
            </button>
          </span>
        ) : (
          <span className="designer-scope-note muted" title={`Your first change here makes a version of its own; everything else keeps following ${from}.`}>
            {`Same as ${from}`}
          </span>
        ))}
      {elsewhere && (
        <button type="button" className="button small subtle" title={`The wheel shows ${layouts.find((layout) => layout.id === onWheel.dashId)?.name ?? 'another dash'} here; show this one`} onClick={onPoint}>
          Use here
        </button>
      )}
    </div>
  )
}

/** The status bar's account of where this dash shows: "Used in 2 places", every place on hover. */
export function UsedIn({ dashId, devices, allDevices }: { dashId: string; devices: readonly Device[]; allDevices: readonly DeviceDashRule[] }) {
  const places = placesOf(dashId, devices, allDevices)
  const text = places.length === 0 ? 'Not used yet' : places.length === 1 ? 'Used in 1 place' : `Used in ${places.length} places`
  return (
    <span className="statusbar-item designer-scope-used" tabIndex={places.length > 0 ? 0 : -1} title={places.map((place) => placeName(place, devices)).join('\n')}>
      {text}
    </span>
  )
}
