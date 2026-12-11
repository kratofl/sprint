import { useContext, useId } from 'react'
import { DashColoursContext } from '@sprint/dashboard'
import type { LinkSample } from '../../bridge'
import type { CarDamage, PitWall, TyreCorner, TyrePosition } from '../pitWallData'
import { brakeHeat, tyreHeat, wearHeat } from '../../colours'
import { damageRows, dentOf, flatSpotLevel, pressureRange, PRESSURE_TARGET, ticksIn, worstZone, type FlatSpotLevel } from '../carDomain'
import { carAlongside } from '../stack'
import { carNumber, playerOf } from '../timing'
import { TileEmpty, TileFrame, type FrameProps, type TileData } from '../tileFrame'
import { useSize } from '../useSize'
import { SCHEMATIC_PARTS, SchematicCar, type Wheel } from './SchematicCar'
import { titled } from './RaceTiles'

const CORNER_NAME: Record<TyreCorner['position'], string> = { FrontLeft: 'FL', FrontRight: 'FR', RearLeft: 'RL', RearRight: 'RR' }

/**
 * One tyre drawn (ported from `corner2` in .dev/mockups/_pitwall3.py): the surface outer, middle
 * and inner across the tread (outer on the car's outside), the core in the middle, the brake
 * inboard, tread and pressure outboard, a tread bar under it. Coloured by the app-wide Colours
 * setting, against the compound's ideal; Settings › Colours previews it too.
 */
export function TyreDrawing({ tyre }: { tyre: TyreCorner }) {
  const { limits } = useContext(DashColoursContext)
  const heat = (celsius: number) => tyreHeat(celsius, tyre.optimalTemp, limits)
  const left = tyre.position === 'FrontLeft' || tyre.position === 'RearLeft'
  const bands = left
    ? [{ label: 'O', value: tyre.outer }, { label: 'M', value: tyre.middle }, { label: 'I', value: tyre.inner }]
    : [{ label: 'I', value: tyre.inner }, { label: 'M', value: tyre.middle }, { label: 'O', value: tyre.outer }]
  const tx = left ? 64 : 96
  const bx = left ? tx + 74 : tx - 22
  const sx = left ? tx - 12 : tx + 72
  const anchor = left ? 'end' : 'start'
  const clip = useId()
  const tread = Math.min(100, Math.max(0, tyre.wearPercent))
  return (
    <div className="pw-corner">
      <span className="pw-corner-name">{CORNER_NAME[tyre.position]}</span>
      <svg viewBox="0 0 220 154" role="img" aria-label={`${CORNER_NAME[tyre.position]}: core ${Math.round(tyre.core)}°, ${Math.round(tyre.pressureKPa)} kPa, ${Math.round(tread)}% tread`}>
        <clipPath id={clip}>
          <rect x={tx} y={22} width={60} height={116} rx={12} />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          {bands.map((band, index) => (
            <rect key={band.label} x={tx + index * 20} y={22} width={20} height={116} className={`pw-band ${heat(band.value)}`} />
          ))}
          <path d={`M${tx},70 h60 M${tx},100 h60`} className="pw-groove" />
        </g>
        {bands.map((band, index) => (
          <g key={band.label}>
            <text x={tx + index * 20 + 10} y={16} className="pw-t-lab">
              {band.label}
            </text>
            <text x={tx + index * 20 + 10} y={40} className="pw-t-val">
              {Math.round(band.value)}
            </text>
          </g>
        ))}
        <rect x={tx} y={22} width={60} height={116} rx={12} className="pw-t-out" />
        <rect x={tx + 12} y={64} width={36} height={34} rx={8} className={`pw-t-core ${heat(tyre.core)}`} />
        <text x={tx + 30} y={80} className="pw-t-core-val">
          {Math.round(tyre.core)}°
        </text>
        <text x={tx + 30} y={92} className="pw-t-small">
          core
        </text>
        <rect x={bx} y={48} width={8} height={64} rx={3} className={`pw-t-brake ${brakeHeat(tyre.brake, limits)}`} />
        <text x={bx + 4} y={128} className="pw-t-val">
          {Math.round(tyre.brake)}°
        </text>
        <text x={bx + 4} y={140} className="pw-t-small">
          brake
        </text>
        <text x={sx} y={58} className="pw-t-big" textAnchor={anchor}>
          {Math.round(tread)}%
        </text>
        <text x={sx} y={72} className="pw-t-side" textAnchor={anchor}>
          tread
        </text>
        <text x={sx} y={104} className="pw-t-big" textAnchor={anchor}>
          {Math.round(tyre.pressureKPa)}
        </text>
        <text x={sx} y={118} className="pw-t-side" textAnchor={anchor}>
          kPa
        </text>
        <rect x={tx} y={146} width={60} height={4} rx={2} className="pw-t-tread" />
        <rect x={tx} y={146} width={(60 * tread) / 100} height={4} rx={2} className="pw-t-tread-fill" />
      </svg>
    </div>
  )
}

const FLAT_SPOT_NAME: Record<FlatSpotLevel, string> = { none: 'None', light: 'Light', medium: 'Medium', heavy: 'Heavy' }
const FLAT_SPOT_STEPS: Record<FlatSpotLevel, number> = { none: 0, light: 1, medium: 2, heavy: 3 }

/** A tyre's flat spot in three steps under its drawing, like the dash's segmented bars. */
function FlatSpotMeter({ position, level }: { position: TyrePosition; level: FlatSpotLevel }) {
  const steps = FLAT_SPOT_STEPS[level]
  return (
    <div className="pw-flat">
      <span className="pw-flat-label">Flat spot</span>
      <span className={`pw-flat-meter ${level}`} role="meter" aria-valuemin={0} aria-valuemax={3} aria-valuenow={steps} aria-valuetext={FLAT_SPOT_NAME[level]} aria-label={`${CORNER_NAME[position]} flat spot`}>
        {[1, 2, 3].map((step) => (
          <i key={step} className={step <= steps ? 'on' : undefined} />
        ))}
      </span>
      <span className={level === 'none' ? 'muted' : 'pw-flat-name'}>{FLAT_SPOT_NAME[level]}</span>
    </div>
  )
}

/** The four tyres as they sit on the car, each with its flat spot, and the colour key. */
export function TyresTile({ data, frame }: { data: TileData; frame: FrameProps }) {
  const wall = data.pitWall
  const tyres = wall?.car.tyres ?? []
  const compound = tyres[0]?.compound
  return (
    <TileFrame frame={frame} title={titled('Tyres', wall)} extra={compound ? <span className="muted">{compound}</span> : undefined} bodyClass="pw-tyres-body">
      {!wall || tyres.length < 4 ? (
        null
      ) : (
        <>
          <div className="pw-tyres">
            {tyres.map((tyre) => (
              <div key={tyre.position} className="pw-tyre-cell">
                <TyreDrawing tyre={tyre} />
                {tyre.flatSpot !== null && <FlatSpotMeter position={tyre.position} level={flatSpotLevel(tyre.flatSpot)} />}
              </div>
            ))}
          </div>
          <div className="pw-legend">
            <span>
              <i className="pw-key cold" />
              cold
            </span>
            <span>
              <i className="pw-key ok" />
              in window
            </span>
            <span>
              <i className="pw-key warm" />
              warm
            </span>
            <span>
              <i className="pw-key hot" />
              hot
            </span>
            <span className="muted">surface outer · middle · inner, core in the middle, brake inboard</span>
          </div>
        </>
      )}
    </TileFrame>
  )
}

const PRESSURE_SERIES = [
  { key: 'fl', label: 'FL' },
  { key: 'fr', label: 'FR' },
  { key: 'rl', label: 'RL' },
  { key: 'rr', label: 'RR' },
] as const satisfies readonly { key: 'fl' | 'fr' | 'rl' | 'rr'; label: string }[]

/** Each tyre's pressure per completed lap of this stint, against the target band. */
export function PressureTile({ data, frame }: { data: TileData; frame: FrameProps }) {
  const wall = data.pitWall
  const [ref, size] = useSize<HTMLDivElement>()
  const pressures = wall?.pressures ?? []
  const margin = { left: 34, right: 12, top: 10, bottom: 22 }
  const width = Math.max(0, size.width)
  const height = Math.max(0, size.height)
  const range = pressureRange(pressures)
  const first = pressures[0]?.lap ?? 0
  const last = pressures[pressures.length - 1]?.lap ?? 1
  const x = (lap: number) => margin.left + ((lap - first) / Math.max(1, last - first)) * (width - margin.left - margin.right)
  const y = (kpa: number) => margin.top + ((range.max - kpa) / Math.max(1, range.max - range.min)) * (height - margin.top - margin.bottom)
  const labelEvery = Math.max(1, Math.ceil(pressures.length / Math.max(1, Math.floor(width / 70))))
  return (
    <TileFrame frame={frame} title="Tyre pressure · this stint" bodyClass="pw-chart-body">
      {!wall ? (
        null
      ) : pressures.length < 2 ? (
        <TileEmpty title="Not enough laps yet" text="Each tyre’s pressure draws here once two laps of this stint are done." />
      ) : (
        <>
          <div className="pw-chart" ref={ref}>
            {width > 0 && height > 0 && (
              <svg width={width} height={height} role="img" aria-label="Tyre pressures over the stint">
                <rect x={margin.left} y={y(PRESSURE_TARGET.high)} width={width - margin.left - margin.right} height={y(PRESSURE_TARGET.low) - y(PRESSURE_TARGET.high)} className="pw-press-band" />
                {ticksIn(range, 5).map((tick) => (
                  <text key={tick} x={margin.left - 6} y={y(tick) + 4} className="pw-axis" textAnchor="end">
                    {tick}
                  </text>
                ))}
                {pressures.map((row, index) =>
                  index % labelEvery === 0 || index === pressures.length - 1 ? (
                    <text key={row.lap} x={x(row.lap)} y={height - 6} className="pw-axis" textAnchor="middle">
                      L{row.lap}
                    </text>
                  ) : null,
                )}
                {PRESSURE_SERIES.map((series) => (
                  <polyline
                    key={series.key}
                    points={pressures.map((row) => `${x(row.lap).toFixed(1)},${y(row[series.key]).toFixed(1)}`).join(' ')}
                    className={`pw-press-line ${series.key}`}
                  />
                ))}
              </svg>
            )}
          </div>
          <div className="pw-legend">
            {PRESSURE_SERIES.map((series) => (
              <span key={series.key}>
                <i className={`pw-line-key ${series.key}`} />
                {series.label}
              </span>
            ))}
            <span className="muted">
              band: target {PRESSURE_TARGET.low}–{PRESSURE_TARGET.high} kPa
            </span>
          </div>
        </>
      )}
    </TileFrame>
  )
}

// Each tyre's place on the drawing.
const WHEEL_AT: Record<TyrePosition, Wheel> = { FrontLeft: 'fl', FrontRight: 'fr', RearLeft: 'rl', RearRight: 'rr' }

/** The car with each dent place in the damage colours, each wheel by the tread it has left, and the last hit pinned on the worst place. */
function DamageCar({ damage, tyres }: { damage: CarDamage; tyres: readonly TyreCorner[] }) {
  const { limits } = useContext(DashColoursContext)
  const worst = worstZone(damage)
  const pin = worst && damage.lastImpact ? SCHEMATIC_PARTS[worst].pin : null
  return (
    <SchematicCar
      label="Damage on the car"
      partClass={(zone) => `pw-dent s${dentOf(damage, zone)}`}
      wheelClass={Object.fromEntries(tyres.map((tyre) => [WHEEL_AT[tyre.position], `pw-wear ${wearHeat(Math.min(100, Math.max(0, tyre.wearPercent)), limits)}`]))}
      extra={
        pin && (
          <g>
            <circle cx={pin[0]} cy={pin[1]} r={7} className="pw-hit" />
            <text x={pin[0]} y={pin[1] + 3.5} className="pw-hit-num">
              1
            </text>
          </g>
        )
      }
    />
  )
}

/** Damage shaded on the car, what it is by side, and the last hit. */
export function DamageTile({ data, frame }: { data: TileData; frame: FrameProps }) {
  const wall = data.pitWall
  const damage = wall?.car.damage ?? null
  return (
    <TileFrame frame={frame} title={titled('Damage', wall)} bodyClass="pw-damage">
      {!wall ? (
        null
      ) : !damage ? (
        <TileEmpty title="No damage data" text="The driver’s game does not report damage for this car." />
      ) : (
        <>
          <div className="pw-damage-car">
            <DamageCar damage={damage} tyres={wall.car.tyres} />
          </div>
          <div className="pw-damage-list">
            {damageRows(damage).map((row) => (
              <div key={row.label} className="pw-damage-row">
                <span className="muted">{row.label}</span>
                <span>
                  <i className={`pw-sev s${row.severity}`} aria-hidden="true" />
                  {row.word}
                </span>
              </div>
            ))}
            {damage.lastImpact && (
              <div className="pw-damage-hit">
                <span className="pw-hit-badge" aria-hidden="true">
                  1
                </span>
                <span>Last hit{damage.lastImpact.lap !== null ? ` · lap ${damage.lastImpact.lap}` : ''}</span>
              </div>
            )}
          </div>
        </>
      )}
    </TileFrame>
  )
}

/** Units on the radar per metre; the radar shows ±15 m sideways and ±20 m lengthwise. */
const RADAR_SCALE = 4

/** Our car in the middle, the cars round it; one alongside goes yellow with an arc on its side. */
export function RadarTile({ data, frame }: { data: TileData; frame: FrameProps }) {
  const wall = data.pitWall
  return (
    <TileFrame frame={frame} title={titled('Radar', wall)} bodyClass="pw-radar-body">
      {wall && <Radar wall={wall} latest={data.latest} />}
    </TileFrame>
  )
}

function Radar({ wall, latest }: { wall: PitWall; latest: LinkSample | null }) {
  const nearest = [...wall.radar].sort((a, b) => Math.hypot(a.right, a.ahead) - Math.hypot(b.right, b.ahead))[0]
  const alongside = carAlongside(wall.radar)
  const side = nearest && alongside ? (nearest.right >= 0 ? 1 : -1) : 0
  const entry = nearest ? wall.field.find((car) => car.id === nearest.id) : undefined
  const speed = latest && latest.speedKph > 10 ? latest.speedKph / 3.6 : null
  // The timing gap when both cars are on the same lap; otherwise the distance over our speed.
  const player = playerOf(wall.field)
  const timed = entry && player && entry.lapsToLeader === player.lapsToLeader ? Math.abs(entry.gapToLeader - player.gapToLeader) : null
  const gap = nearest
    ? timed !== null
      ? `${timed.toFixed(1)} s`
      : speed !== null
        ? `${(Math.abs(nearest.ahead) / speed).toFixed(1)} s`
        : `${Math.round(Math.abs(nearest.ahead))} m`
    : ''
  const label = nearest ? `#${entry ? carNumber(entry) : nearest.id} · ${gap}` : 'Clear'
  return (
    <svg className="pw-radar" viewBox="-60 -80 120 160" role="img" aria-label={nearest ? `Nearest car ${label}` : 'No car near'}>
      <circle r={70} className="pw-radar-ring" />
      <circle r={40} className="pw-radar-ring" />
      {wall.radar.map((car) => {
        const x = car.right * RADAR_SCALE
        const y = -car.ahead * RADAR_SCALE
        if (Math.abs(x) > 64 || Math.abs(y) > 84) return null
        const near = alongside && car === nearest
        // Placed by a transform, so the CSS glides each car to where the next update puts it.
        return <rect key={car.id} x={-7} y={-14} width={14} height={28} rx={4} style={{ transform: `translate(${x}px, ${y}px)` }} className={near ? 'pw-radar-car near' : 'pw-radar-car'} />
      })}
      <rect x={-7} y={-14} width={14} height={28} rx={4} className="pw-radar-you" />
      {side !== 0 && <path d={side > 0 ? 'M14 -20 A60 60 0 0 1 40 30' : 'M-14 -20 A60 60 0 0 0 -40 30'} className="pw-radar-warn" />}
      <text x={0} y={60} className="pw-radar-label">
        {label}
      </text>
    </svg>
  )
}
