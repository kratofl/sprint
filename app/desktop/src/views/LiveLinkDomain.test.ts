import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkFacts, radioReach } from './LiveLinkDomain'

test('the link panel words each fact, and an unknown one as a dash', () => {
  assert.deepEqual(linkFacts({ path: 'Ipv4', roundTripMs: 38, sampleRate: 29.6, lossPercent: 0.5 }), {
    route: 'Direct over the internet',
    delay: '38 ms',
    telemetry: '30 frames/s',
    lost: '0.5 %',
  })
  const unknown = linkFacts({ path: 'LocalNetwork', roundTripMs: null, sampleRate: 0, lossPercent: null })
  assert.equal(unknown.delay, '—')
  assert.equal(unknown.lost, '—')
})

test('the radio says what reaches the wheel, as far as the driver’s Sprint takes it', () => {
  assert.equal(radioReach({ canSend: true, canSendFuel: true }), 'Messages, target laps and fuel')
  assert.equal(radioReach({ canSend: true, canSendFuel: false }), 'Messages and target laps')
  assert.equal(radioReach({ canSend: false, canSendFuel: false }), 'Needs a newer Sprint')
  assert.equal(radioReach(null), 'Needs a newer Sprint')
})
