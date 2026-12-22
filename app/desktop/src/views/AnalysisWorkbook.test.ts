import assert from 'node:assert/strict'
import { test } from 'node:test'
import { onPage, removeChart, toggleChannel } from './AnalysisLapLayout'
import { SPRINT_WORKBOOK, addPage, pageAlong, pageChanged, pageOf, parseWorkbook, removePage, resetPage, setPageLayout, storedWorkbook } from './AnalysisWorkbook'

const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value))

test('Sprint’s five pages, each as Sprint ships it until the driver changes it', () => {
  assert.deepEqual(
    SPRINT_WORKBOOK.pages.map((page) => page.name),
    ['Summary', 'Driving', 'Tyres', 'Brakes', 'Energy'],
  )
  assert.ok(SPRINT_WORKBOOK.pages.every((page) => !pageChanged(page)))
  // Kept and read back, nothing reads as changed.
  assert.ok(parseWorkbook(roundTrip(storedWorkbook(SPRINT_WORKBOOK))).pages.every((page) => !pageChanged(page)))
})

test('a page changed is kept, and Reset page returns Sprint’s', () => {
  const tyres = pageOf(SPRINT_WORKBOOK, 'tyres')
  const changed = setPageLayout(SPRINT_WORKBOOK, 'tyres', removeChart(tyres.layout, 'tyreWear'))
  const kept = parseWorkbook(roundTrip(storedWorkbook(changed)))
  assert.deepEqual(onPage(pageOf(kept, 'tyres').layout), ['tyreTemp', 'tyrePressure'])
  assert.equal(pageChanged(pageOf(kept, 'tyres')), true)
  assert.equal(pageChanged(pageOf(resetPage(kept, 'tyres'), 'tyres')), false)
})

test('+ adds a page after Sprint’s, starting as the Driving page; only an added page can be removed', () => {
  const { book, id } = addPage(SPRINT_WORKBOOK)
  assert.deepEqual([id, pageOf(book, id).name], ['page-6', 'Page 6'])
  assert.deepEqual(onPage(pageOf(book, id).layout), onPage(pageOf(book, 'driving').layout))
  const kept = parseWorkbook(roundTrip(storedWorkbook(setPageLayout(book, id, toggleChannel(pageOf(book, id).layout, 'rpm')))))
  assert.equal(pageOf(kept, id).name, 'Page 6')
  assert.ok(onPage(pageOf(kept, id).layout).includes('rpm'))
  assert.equal(removePage(book, 'summary'), book)
  assert.equal(removePage(book, id).pages.length, 5)
})

test('next and previous page wrap round', () => {
  assert.equal(pageAlong(SPRINT_WORKBOOK, 'energy', 1), 'summary')
  assert.equal(pageAlong(SPRINT_WORKBOOK, 'summary', -1), 'energy')
})

test('a lap layout kept before the workbook becomes its Driving page', () => {
  const book = parseWorkbook(null, { items: [{ kind: 'chart', draws: ['gear'], height: null }], seen: ['speed', 'throttle', 'brake', 'steering', 'gear', 'settings'] })
  assert.deepEqual(onPage(pageOf(book, 'driving').layout), ['gear'])
  assert.equal(pageChanged(pageOf(book, 'summary')), false)
})
