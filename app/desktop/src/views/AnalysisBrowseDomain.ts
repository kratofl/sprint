/**
 * Shared by the lists that pick a car first (Sessions, Setups): cars by racing class, and a game's
 * name as people say it. Pure.
 */

const CLASS_ORDER = ['HYP', 'GTP', 'LMP2', 'LMP2 ELMS', 'LMP3', 'LMGT3', 'GTE', 'GT3']
const CLASS_NAMES: Record<string, string> = { HYP: 'Hypercar', LMP2: 'LMP2 · WEC', 'LMP2 ELMS': 'LMP2 · ELMS' }

/** A class's heading: "Hypercar", "LMP2 · ELMS"; the tag itself for the rest. */
const className = (tag: string): string => CLASS_NAMES[tag] ?? tag

/** One class and its cars. */
export type ClassSection<T> = { tag: string; name: string; cars: T[] }

/** Where a class tag sorts among the classes: the racing order, unknown classes after, "Other" last. */
const classRank = (tag: string): number => (tag === 'Other' ? 1000 : CLASS_ORDER.includes(tag) ? CLASS_ORDER.indexOf(tag) : 100)

/**
 * Cars by class: racing's order (Hypercar, LMP2, …), classes the list does not know after it by
 * name, "Other" last. Within a class, the car with the most of what `count` counts (entries on
 * Sessions, setups on Setups) first.
 */
export function classSections<T extends { classTag: string }>(cars: readonly T[], count: (car: T) => number): ClassSection<T>[] {
  const sections = new Map<string, T[]>()
  for (const car of cars) sections.set(car.classTag, [...(sections.get(car.classTag) ?? []), car])
  return [...sections]
    .sort(([a], [b]) => classRank(a) - classRank(b) || a.localeCompare(b))
    .map(([tag, inClass]) => ({ tag, name: className(tag), cars: [...inClass].sort((a, b) => count(b) - count(a)) }))
}

/** "Le Mans Ultimate" for the names a game goes by in records ("LeMansUltimate", "LMU"). */
export function gameName(game: string): string {
  const folded = game.replace(/\s+/g, '').toLowerCase()
  return folded === 'lemansultimate' || folded === 'lmu' ? 'Le Mans Ultimate' : game
}
