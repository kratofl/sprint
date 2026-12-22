import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyFilters, displayChanged, filterChoices, flipFilterVerb, toggleFilterValue, toggleShown, valuesLabel, verbLabel, type FilterProperty, type FilterSentence } from './listView'

type Car = { name: string; class: string; tracks: string[] }

const cars: Car[] = [
  { name: 'Porsche 963', class: 'Hypercar', tracks: ['Spa', 'Monza'] },
  { name: 'Ferrari 499P', class: 'Hypercar', tracks: ['Spa'] },
  { name: 'Oreca 07', class: 'LMP2', tracks: ['Monza'] },
]

const properties: FilterProperty<Car>[] = [
  { id: 'class', label: 'Class', valuesOf: (car) => [car.class] },
  { id: 'track', label: 'Track', valuesOf: (car) => car.tracks },
]

const names = (list: Car[]) => list.map((car) => car.name)

test('"is" keeps the items with one of the values, "is not" drops them', () => {
  assert.deepEqual(names(applyFilters(cars, properties, [{ property: 'class', verb: 'is', values: ['Hypercar'] }])), ['Porsche 963', 'Ferrari 499P'])
  assert.deepEqual(names(applyFilters(cars, properties, [{ property: 'track', verb: 'isNot', values: ['Spa'] }])), ['Oreca 07'])
})

test('every sentence has to hold', () => {
  const sentences: FilterSentence[] = [
    { property: 'class', verb: 'is', values: ['Hypercar'] },
    { property: 'track', verb: 'is', values: ['Monza'] },
  ]
  assert.deepEqual(names(applyFilters(cars, properties, sentences)), ['Porsche 963'])
})

test('a property offers its values among what the other sentences leave, a picked one kept at 0', () => {
  const sentences: FilterSentence[] = [
    { property: 'class', verb: 'is', values: ['LMP2'] },
    { property: 'track', verb: 'is', values: ['Spa'] },
  ]
  assert.deepEqual(filterChoices(cars, properties, sentences, 'track'), [
    { value: 'Monza', count: 1 },
    { value: 'Spa', count: 0 },
  ])
})

test('picking values builds the sentence, taking the last one off removes it', () => {
  let sentences = toggleFilterValue([], 'class', 'Hypercar')
  assert.deepEqual(sentences, [{ property: 'class', verb: 'is', values: ['Hypercar'] }])
  sentences = toggleFilterValue(sentences, 'class', 'LMP2')
  assert.deepEqual(sentences[0]?.values, ['Hypercar', 'LMP2'])
  sentences = toggleFilterValue(toggleFilterValue(sentences, 'class', 'Hypercar'), 'class', 'LMP2')
  assert.deepEqual(sentences, [])
})

test('the sentence reads as it filters', () => {
  const one: FilterSentence = { property: 'track', verb: 'is', values: ['Spa'] }
  const three: FilterSentence = { property: 'track', verb: 'is', values: ['Spa', 'Monza', 'Imola'] }
  assert.equal(verbLabel(one), 'is')
  assert.equal(verbLabel(flipFilterVerb([one], 'track')[0] ?? one), 'is not')
  assert.equal(verbLabel(flipFilterVerb([three], 'track')[0] ?? three), 'is none of')
  assert.equal(valuesLabel(three, 'tracks'), '3 tracks')
  assert.equal(valuesLabel({ ...three, values: ['Spa', 'Monza'] }, 'tracks'), 'Spa, Monza')
})

test('Display is changed until it matches Sprint’s layout again, shown properties in any order', () => {
  const defaults = { group: 'state', shown: ['track', 'when'] }
  assert.equal(displayChanged({ group: 'state', shown: ['when', 'track'] }, defaults), false)
  assert.equal(displayChanged({ group: 'kind', shown: ['track', 'when'] }, defaults), true)
  assert.equal(displayChanged({ group: 'state', shown: ['track'] }, defaults), true)
})

test('a property turned back on returns to its own place', () => {
  const order = ['kind', 'track', 'when'] as const
  assert.deepEqual(toggleShown(['track', 'when'], 'kind', order), ['kind', 'track', 'when'])
  assert.deepEqual(toggleShown(['kind', 'track', 'when'], 'track', order), ['kind', 'when'])
})
