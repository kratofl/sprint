import assert from 'node:assert/strict'
import { test } from 'node:test'
import { homeDevices, type RigState } from './HomeDomain'

// ── Fixtures ─────────────────────────────────────────────────────────────

function state(overrides: Partial<RigState>): RigState {
  return {
    catalog: {},
    devices: [],
    dashLayouts: [],
    screens: [],
    ...overrides,
  }
}

const screenDevice = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, type: 'screen', width: 800, height: 480, ...extra })

const screen = (deviceId: string, connectionState: string) => ({
  deviceId,
  width: 800,
  height: 480,
  refreshHz: 30,
  layout: null,
  status: '',
  hardware: { status: { state: connectionState }, performance: {} },
})

// ── homeDevices ──────────────────────────────────────────────────────────

test('homeDevices lists enabled screen devices, connected first, with a status word for each', () => {
  const sprint = state({
    devices: [
      screenDevice('unplugged'),
      screenDevice('live'),
      screenDevice('never-seen'),
      screenDevice('off', { disabled: true }),
      { id: 'pedals', name: 'Pedals', type: 'input' },
    ],
    screens: [screen('unplugged', 'Disconnected'), screen('live', 'Connected'), screen('off', 'Connected')],
  })

  const devices = homeDevices(sprint)

  assert.deepEqual(
    devices.map((entry) => [entry.device.id, entry.connected, entry.status.label, entry.status.tone]),
    [
      ['live', true, 'Connected', 'success'],
      ['unplugged', false, 'Not found', 'neutral'],
      ['never-seen', false, 'Not found', 'neutral'],
    ],
  )
})
