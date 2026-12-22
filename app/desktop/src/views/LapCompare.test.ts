import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CorpusLap } from './AnalysisDomain'
import { COMPARE_BEST, addLapRows, addToCompare, canAddToCompare, compareTone, comparedLaps, lapStep, pickedLaps, removeFromCompare, replaceInCompare, toggleCompare } from './LapCompare'

function lap(sessionId: string, lapNumber: number, lapTimeSeconds: number, sharedFrom: string | null = null, hasChannels = true): CorpusLap {
  return {
    sessionId,
    lapNumber,
    label: `Lap ${lapNumber}`,
    detail: '',
    lapTimeSeconds,
    tier: hasChannels ? 'FullTrace' : 'TimeOnly',
    context: { game: 'LMU', trackCourse: 'Spa', carModel: 'Porsche 963', carType: null, livery: null, trackLengthMeters: null, carClass: null },
    sessionStartedAt: null,
    sharedFrom,
    traceId: `${sessionId}/${lapNumber}`,
    hasChannels,
    unavailableReason: null,
    outing: 0,
    frontCompound: null,
    rearCompound: null,
    fuelUsedLiters: null,
    completedAt: null,
    pitLane: null,
    sectors: [],
    notes: [],
  }
}

// Every lap with a line here, fastest first, as the host sends them.
const ada = lap('shared', 3, 124.88, 'Ada Brandt')
const best = lap('practice', 6, 125.263)
const quali = lap('quali', 2, 125.441)
const second = lap('practice', 2, 125.918)
const older = lap('older', 5, 125.871)
const drawable = [ada, best, quali, older, second]
const names = (laps: readonly CorpusLap[]) => laps.map((each) => `${each.sessionId}/${each.lapNumber}`)

test('a lap opens against your best here; your best itself opens alone', () => {
  assert.deepEqual(names(comparedLaps(COMPARE_BEST, second, drawable)), ['practice/6'])
  assert.deepEqual(comparedLaps(COMPARE_BEST, best, drawable), [])
})

test('the set grows to five laps, each once, never the shown one; removing moves the rest up a colour', () => {
  let choice = addToCompare(COMPARE_BEST, second, drawable, ada)
  assert.deepEqual(names(comparedLaps(choice, second, drawable)), ['practice/6', 'shared/3'])
  assert.equal(addToCompare(choice, second, drawable, ada), choice)
  assert.equal(addToCompare(choice, second, drawable, second), choice)
  choice = addToCompare(addToCompare(choice, second, drawable, quali), second, drawable, older)
  assert.equal(comparedLaps(choice, second, drawable).length, 4)
  assert.equal(addToCompare(choice, second, drawable, lap('x', 1, 130)), choice)
  choice = removeFromCompare(choice, second, drawable, best)
  assert.deepEqual(names(comparedLaps(choice, second, drawable)), ['shared/3', 'quali/2', 'older/5'])
})

test('a lap replaced keeps its place and colour; one already in the set leaves its old place', () => {
  const choice = addToCompare(addToCompare(COMPARE_BEST, second, drawable, ada), second, drawable, quali)
  assert.deepEqual(names(comparedLaps(replaceInCompare(choice, second, drawable, ada, older), second, drawable)), ['practice/6', 'older/5', 'quali/2'])
  assert.deepEqual(names(comparedLaps(replaceInCompare(choice, second, drawable, best, quali), second, drawable)), ['quali/2', 'shared/3'])
})

test('a picked lap keeps its colour on both pages, also when another picked lap is opened', () => {
  let choice = toggleCompare(toggleCompare(toggleCompare(COMPARE_BEST, ada), quali), older)
  assert.deepEqual([ada, quali, older].map((each) => compareTone(choice, each)), ['lap1', 'lap2', 'lap3'])
  // Opening quali: the others are drawn in the colours the weekend rings them in.
  assert.deepEqual(names(comparedLaps(choice, quali, drawable)), ['shared/3', 'older/5'])
  assert.deepEqual([ada, older].map((each) => compareTone(choice, each)), ['lap1', 'lap3'])
  // Quali keeps its slot through an edit, so the lap added takes the fourth colour, and the set is then full.
  choice = addToCompare(choice, quali, drawable, best)
  assert.equal(compareTone(choice, best), 'lap4')
  assert.equal(compareTone(choice, older), 'lap3')
  assert.ok(!canAddToCompare(choice, quali, drawable))
  assert.equal(compareTone(COMPARE_BEST, best), 'lap1', 'the default compares with your best in the first colour')
})

test('Shift+click on the pace chart adds a lap or takes it out; Sprint’s default rings nothing', () => {
  assert.deepEqual(pickedLaps(COMPARE_BEST), [])
  const one = toggleCompare(COMPARE_BEST, quali)
  assert.deepEqual(pickedLaps(one).map((key) => key.lapNumber), [2])
  assert.deepEqual(pickedLaps(toggleCompare(one, quali)), [])
})

test('steps go by lap number among the session’s laps with a line; the fastest is none when shown', () => {
  const laps = [lap('practice', 1, 127), lap('practice', 2, 126, null, false), lap('practice', 3, 125.5), lap('practice', 4, 126.2)]
  assert.equal(lapStep(laps, laps[2], 'before')?.lapNumber, 1)
  assert.equal(lapStep(laps, laps[0], 'after')?.lapNumber, 3)
  assert.equal(lapStep(laps, laps[3], 'after'), null)
  assert.equal(lapStep(laps, laps[0], 'fastest')?.lapNumber, 3)
  assert.equal(lapStep(laps, laps[2], 'fastest'), null)
})

test('+ Lap: suggestions first, then this weekend, earlier and friends, each lap once; a search narrows them all', () => {
  const rows = addLapRows({
    shown: second,
    compared: [best],
    drawable,
    entrySessionIds: new Set(['practice', 'quali']),
    describe: (of) => ({ session: of.sessionId === 'quali' ? 'Qualifying' : 'Practice', day: 'Sun, Sep 28' }),
    query: '',
  })
  assert.deepEqual(
    rows.map((row) => [row.group, row.what, row.inSet]),
    [
      ['suggested', 'Your best here', true],
      ['suggested', 'Fastest friend', false],
      ['weekend', 'Qualifying · Lap 2', false],
      ['earlier', 'Practice · Lap 5', false],
    ],
  )
  assert.equal(rows[1].gap.toFixed(3), '-1.038')
  const found = addLapRows({ shown: second, compared: [], drawable, entrySessionIds: new Set(['practice']), describe: () => ({ session: 'Practice', day: 'Sun' }), query: 'ada' })
  assert.deepEqual(found.map((row) => row.who), ['Ada Brandt'])
})
