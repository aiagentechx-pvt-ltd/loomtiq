import fc from 'fast-check';
import { pickReplacement, pickUnits, type PickingRule, type PickInput } from '../domain';

const seed = 'request-1:LOT-A';
const pickingRules: PickingRule[] = ['systematic', 'random'];

function unitsAt(positions: readonly number[]) {
  return positions.map((position) => ({ id: `unit-${position}`, position }));
}

function rollsOf(count: number) {
  return unitsAt(Array.from({ length: count }, (_roll, index) => index + 1));
}

function inputOf(changes: Partial<PickInput<{ id: string; position: number }>>) {
  return {
    units: rollsOf(40),
    excludedIds: new Set<string>(),
    selection: 'systematic' as const,
    seed,
    ...changes,
  };
}

function positionsOf(units: readonly { position: number }[]): number[] {
  return units.map((unit) => unit.position);
}

describe('picking the units of a sample', () => {
  it('#2043 TC5 picks units the same distance apart from the first place the seed gives', () => {
    expect(positionsOf(pickUnits(inputOf({}), 4))).toEqual([8, 18, 28, 38]);
  });

  it('#2043 TC5 picks the same units whatever order they are given in', () => {
    const reversed = [...rollsOf(40)].reverse();
    expect(pickUnits(inputOf({ units: reversed }), 4)).toEqual(pickUnits(inputOf({}), 4));
  });

  it('#2043 TC6 picks as many different free units as asked, in order, the same for the same seed', () => {
    const pick = fc.record({
      positions: fc.uniqueArray(fc.integer({ min: 1, max: 500 }), { maxLength: 60 }),
      isExcluded: fc.func(fc.boolean()),
      count: fc.nat({ max: 70 }),
      selection: fc.constantFrom(...pickingRules),
      anySeed: fc.string(),
    });
    fc.assert(
      fc.property(pick, ({ positions, isExcluded, count, selection, anySeed }) => {
        const units = unitsAt(positions);
        const free = units.filter((unit) => !isExcluded(unit.position));
        const excludedIds = new Set(
          units.filter((unit) => !free.includes(unit)).map((unit) => unit.id),
        );
        const input = inputOf({ units, excludedIds, selection, seed: anySeed });
        const picked = pickUnits(input, count);
        const places = positionsOf(picked);

        expect(picked).toHaveLength(Math.min(count, free.length));
        expect(new Set(places).size).toBe(picked.length);
        expect(free).toEqual(expect.arrayContaining(picked));
        expect(places).toEqual([...places].sort((first, second) => first - second));
        expect(pickUnits(input, count)).toEqual(picked);
      }),
    );
  });

  it.each(pickingRules)(
    '#2043 TC7 picks all that remain when too few are free (%s)',
    (selection) => {
      const excludedIds = new Set(['unit-1', 'unit-2', 'unit-4']);
      const input = inputOf({ units: rollsOf(5), excludedIds, selection });
      expect(positionsOf(pickUnits(input, 4))).toEqual([3, 5]);
    },
  );
});

describe('replacing a unit taken out of a sample', () => {
  const lastTwoFree = { units: rollsOf(6), excludedIds: new Set(['unit-3', 'unit-4', 'unit-6']) };

  it('#2043 TC8 takes the next free unit after the one taken out', () => {
    const replacement = pickReplacement(inputOf(lastTwoFree), { position: 3, removalCount: 1 });
    expect(replacement?.position).toBe(5);
  });

  it('#2043 TC8 goes on from the first place after the last', () => {
    const replacement = pickReplacement(inputOf(lastTwoFree), { position: 6, removalCount: 1 });
    expect(replacement?.position).toBe(1);
  });

  it('#2043 TC8 draws again for each removal when the plan picks at random', () => {
    const input = inputOf({ selection: 'random' });
    const drawn = [1, 2, 3].map(
      (removalCount) => pickReplacement(input, { position: 1, removalCount })?.position,
    );
    expect(drawn).toEqual([29, 17, 1]);
  });

  it.each(pickingRules)('#2043 TC8 finds none when no unit is left (%s)', (selection) => {
    const input = inputOf({ units: rollsOf(1), excludedIds: new Set(['unit-1']), selection });
    expect(pickReplacement(input, { position: 1, removalCount: 1 })).toBeNull();
  });
});
