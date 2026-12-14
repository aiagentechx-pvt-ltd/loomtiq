import { stockCountLimits } from '@loomtiq/contracts';
import { coreMovementTypes } from '../domain/movement-type';
import { stockCountPackSchema } from '../domain/stock-count-pack';
import {
  countablePlaceTypes,
  expandCountScope,
  stockCountMaxLines,
  type CountScopePlace,
} from '../domain/stock-count-scope';

function place(input: {
  id: string;
  path: string;
  locationType: string;
  active?: boolean;
}): CountScopePlace {
  return {
    id: input.id,
    path: input.path,
    code: input.path,
    locationType: input.locationType,
    active: input.active ?? true,
  };
}

describe('stock count scope', () => {
  it('CNT-T03 TC2 expands a named place to itself and active countable places under it, without regard to case', () => {
    const named = place({ id: 'a1', path: 'a1', locationType: 'storage' });
    const branchPlaces = [
      place({ id: 'a1', path: 'A1', locationType: 'storage' }),
      place({ id: 'r1', path: 'A1/R1', locationType: 'storage' }),
      place({ id: 'r2', path: 'A1/R2', locationType: 'storage', active: false }),
      place({ id: 'prd', path: 'A1/PRD', locationType: 'production' }),
      place({ id: 'a10', path: 'A10', locationType: 'storage' }),
    ];
    const scope = expandCountScope([named], branchPlaces);
    expect(scope.map((row) => row.path).sort()).toEqual(['A1', 'A1/R1']);
  });

  it('CNT-T03 TC9 countable place types are the physical types the adjustment routes allow', () => {
    const adjustment = coreMovementTypes.find((type) => type.key === 'adjustment');
    if (adjustment === undefined) {
      throw new Error('core movement types need adjustment');
    }
    const allowed = new Set<string>();
    for (const route of adjustment.routes) {
      for (const locationType of [...route.from, ...route.to]) {
        if (locationType !== 'adjustment') {
          allowed.add(locationType);
        }
      }
    }
    expect([...countablePlaceTypes].sort()).toEqual([...allowed].sort());
  });

  it('CNT-T03 TC12 takes the smaller of the pack limit and the ceiling, and the ceiling when the pack gave none', () => {
    expect(stockCountMaxLines(100, 5000)).toBe(100);
    expect(stockCountMaxLines(9000, 5000)).toBe(5000);
    expect(stockCountMaxLines(undefined, 5000)).toBe(5000);
    expect(stockCountPackSchema.safeParse({ maxLines: 5001 }).success).toBe(false);
    expect(stockCountPackSchema.safeParse({ maxLines: 0 }).success).toBe(false);
    expect(stockCountPackSchema.safeParse({ maxLines: 1.5 }).success).toBe(false);
    expect(
      stockCountPackSchema.safeParse({ maxLines: stockCountLimits.linesCeiling }).success,
    ).toBe(true);
  });
});
