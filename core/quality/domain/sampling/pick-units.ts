import type { SamplingPlan } from '@loomtiq/contracts';
import { seededRandom, type SeededRandom } from './seeded-random';

/** A unit of an inspection. The pick rests on its stored place, never on its label. */
export interface PickableUnit {
  readonly id: string;
  readonly position: number;
}

/** How the system picks. With `manual` it picks nothing. */
export type PickingRule = Exclude<SamplingPlan['selection'], 'manual'>;

export interface PickInput<Unit extends PickableUnit> {
  readonly units: readonly Unit[];
  /** Units that cannot be picked. */
  readonly excludedIds: ReadonlySet<string>;
  readonly selection: PickingRule;
  /** The same seed picks the same units. */
  readonly seed: string;
}

/** The seed of one lot's picks. It rests on the request, so a repeated start picks the same units. */
export function lotSeed(requestId: string, lotCode: string | null): string {
  return `${requestId}:${lotCode ?? ''}`;
}

function byPosition(first: PickableUnit, second: PickableUnit): number {
  return first.position - second.position;
}

function poolOf<Unit extends PickableUnit>({ units, excludedIds }: PickInput<Unit>): Unit[] {
  return units.filter((unit) => !excludedIds.has(unit.id)).sort(byPosition);
}

/** Units the same distance apart, from a drawn first place. */
function pickSystematic<Unit>(pool: readonly Unit[], count: number, random: SeededRandom): Unit[] {
  const step = Math.floor(pool.length / count);
  const first = random(step);
  return pool.filter((_unit, place) => {
    const distance = place - first;
    return distance >= 0 && distance % step === 0 && distance / step < count;
  });
}

/** Draws units one at a time; a drawn unit cannot be drawn again. */
function pickRandom<Unit>(pool: readonly Unit[], count: number, random: SeededRandom): Unit[] {
  const left = [...pool];
  return Array.from({ length: count }).flatMap(() => left.splice(random(left.length), 1));
}

/** Picks `count` units, or all that can be picked when there are fewer, in the order of their places. */
export function pickUnits<Unit extends PickableUnit>(
  input: PickInput<Unit>,
  count: number,
): Unit[] {
  const pool = poolOf(input);
  if (count <= 0) {
    return [];
  }
  if (count >= pool.length) {
    return pool;
  }
  const random = seededRandom(input.seed);
  const pick = input.selection === 'systematic' ? pickSystematic : pickRandom;
  return pick(pool, count, random).sort(byPosition);
}

/**
 * The unit that takes the place of one taken out: with `systematic` the next free one after it,
 * going on from the first place after the last; with `random` a draw of its own for each removal.
 * Null when none is left. The unit taken out is among the excluded.
 */
export function pickReplacement<Unit extends PickableUnit>(
  input: PickInput<Unit>,
  removal: { position: number; removalCount: number },
): Unit | null {
  const pool = poolOf(input);
  if (input.selection === 'systematic') {
    return pool.find((unit) => unit.position > removal.position) ?? pool[0] ?? null;
  }
  const random = seededRandom(`${input.seed}:replace:${removal.removalCount}`);
  return pool[random(pool.length)] ?? null;
}
