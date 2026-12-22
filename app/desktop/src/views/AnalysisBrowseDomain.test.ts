import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classSections, gameName } from './AnalysisBrowseDomain'

const car = (model: string, classTag: string, count: number) => ({ model, classTag, count })

test('cars sit in racing’s class order, unknown classes after, Other last, the most driven first in each', () => {
  const cars = [car('BMW M4', 'LMGT3', 1), car('Mystery', 'Other', 4), car('Oreca 07', 'LMP2 ELMS', 1), car('Cadillac', 'HYP', 1), car('Porsche 963', 'HYP', 3), car('Kart', 'KZ', 2)]
  assert.deepEqual(
    classSections(cars, (each) => each.count).map((section) => [section.name, section.cars.map((each) => each.model)]),
    [
      ['Hypercar', ['Porsche 963', 'Cadillac']],
      ['LMP2 · ELMS', ['Oreca 07']],
      ['LMGT3', ['BMW M4']],
      ['KZ', ['Kart']],
      ['Other', ['Mystery']],
    ],
  )
})

test('a game goes by its full name, whatever the record calls it', () => {
  assert.deepEqual([gameName('LeMansUltimate'), gameName('LMU'), gameName('iRacing')], ['Le Mans Ultimate', 'Le Mans Ultimate', 'iRacing'])
})
