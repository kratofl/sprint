// How a list page is filtered and shown (docs/design/DESIGN.md: Filter, Display). Pure: the page's
// domain file names its properties, FilterBar.tsx and DisplayButton.tsx draw them.

// ── Filters as sentences ────────────────────────────────────────────────────

/** One property a list can be filtered by: its name and each item's values for it (a plan's car). */
export type FilterProperty<T> = { id: string; label: string; valuesOf: (item: T) => readonly string[] }

/** "is" keeps the items with one of the values, "isNot" drops them. */
export type FilterVerb = 'is' | 'isNot'

/** One filter, read as a sentence: "Class is Hypercar", "Track is none of Spa, Monza". */
export type FilterSentence = { property: string; verb: FilterVerb; values: readonly string[] }

/** One value a property offers, with how many items have it. */
export type FilterChoice = { value: string; count: number }

const matches = <T>(item: T, property: FilterProperty<T>, sentence: FilterSentence): boolean => {
  const has = property.valuesOf(item).some((value) => sentence.values.includes(value))
  return sentence.verb === 'is' ? has : !has
}

/** The items every sentence keeps, in their order. A sentence naming no known property keeps everything. */
export function applyFilters<T>(items: readonly T[], properties: readonly FilterProperty<T>[], sentences: readonly FilterSentence[]): T[] {
  return items.filter((item) =>
    sentences.every((sentence) => {
      const property = properties.find((candidate) => candidate.id === sentence.property)
      return property === undefined || matches(item, property, sentence)
    }),
  )
}

/**
 * The values `propertyId` offers, with how many items each has among those the OTHER sentences
 * leave (pick a car and Track offers that car's tracks). A value already picked stays, at 0 if the
 * others rule it out, so it can still be taken off. By name, numbers in order.
 */
export function filterChoices<T>(items: readonly T[], properties: readonly FilterProperty<T>[], sentences: readonly FilterSentence[], propertyId: string): FilterChoice[] {
  const property = properties.find((candidate) => candidate.id === propertyId)
  if (!property) return []
  const picked = sentences.find((sentence) => sentence.property === propertyId)?.values ?? []
  const counts = new Map<string, number>(picked.map((value) => [value, 0]))
  const others = sentences.filter((sentence) => sentence.property !== propertyId)
  for (const item of applyFilters(items, properties, others)) {
    for (const value of new Set(property.valuesOf(item))) {
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
    }
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }))
}

/** The sentences with `value` taken onto or off `propertyId`'s; a sentence left without values goes. */
export function toggleFilterValue(sentences: readonly FilterSentence[], propertyId: string, value: string): FilterSentence[] {
  const current = sentences.find((sentence) => sentence.property === propertyId)
  if (!current) return [...sentences, { property: propertyId, verb: 'is', values: [value] }]
  const values = current.values.includes(value) ? current.values.filter((candidate) => candidate !== value) : [...current.values, value]
  return values.length === 0 ? removeFilter(sentences, propertyId) : sentences.map((sentence) => (sentence === current ? { ...sentence, values } : sentence))
}

/** "is" turns into "is not" and back. */
export const flipFilterVerb = (sentences: readonly FilterSentence[], propertyId: string): FilterSentence[] =>
  sentences.map((sentence) => (sentence.property === propertyId ? { ...sentence, verb: sentence.verb === 'is' ? 'isNot' : 'is' } : sentence))

export const removeFilter = (sentences: readonly FilterSentence[], propertyId: string): FilterSentence[] =>
  sentences.filter((sentence) => sentence.property !== propertyId)

/** The verb as the sentence reads: "is", "is not", and with several values "is any of", "is none of". */
export const verbLabel = (sentence: FilterSentence): string =>
  sentence.verb === 'is' ? (sentence.values.length > 1 ? 'is any of' : 'is') : sentence.values.length > 1 ? 'is none of' : 'is not'

/** The values as the sentence reads: "Hypercar", "Spa, Monza", then "3 tracks" past two. */
export const valuesLabel = (sentence: FilterSentence, plural: string): string =>
  sentence.values.length <= 2 ? sentence.values.join(', ') : `${sentence.values.length} ${plural}`

// ── Display ─────────────────────────────────────────────────────────────────

/** A page's Display choices: each a choice's id, or the ids of the properties shown. */
export type DisplayValues = Readonly<Record<string, string | readonly string[]>>

const sameValue = (a: string | readonly string[] | undefined, b: string | readonly string[] | undefined): boolean =>
  typeof a === 'string' || typeof b === 'string' || a === undefined || b === undefined
    ? a === b
    : a.length === b.length && a.every((value) => b.includes(value))

/** Whether Display differs from Sprint's layout, so "Reset to Sprint's layout" has something to do. */
export const displayChanged = <D extends DisplayValues>(current: D, defaults: D): boolean =>
  Object.keys(defaults).some((key) => !sameValue(current[key], defaults[key]))

/** The shown properties with `id` turned on or off, kept in the page's own order (`order`). */
export const toggleShown = <P extends string>(shown: readonly P[], id: P, order: readonly P[]): P[] => {
  const next = shown.includes(id) ? shown.filter((candidate) => candidate !== id) : [...shown, id]
  return order.filter((candidate) => next.includes(candidate))
}
