import fc from 'fast-check';
import { useTestDatabase } from '@loomtiq/testing';
import { clerk, unitCodeOf, useFixtureDatabase } from '../inventory-fixtures';
import { checkAllInvariants } from './invariants';
import {
  ISSUE_PRODUCTION_KINDS,
  runSimSequence,
  runSimStep,
  seedSimulationWorld,
  stepArbitrary,
  type AllowedRefusal,
  type IssueProductionKind,
  type SimStep,
} from './simulation-steps';

/** CO-Q5 default: three fixed seeds; numRuns sized for about 90 s total. */
const SIMULATION_SEEDS = [101, 202, 303] as const;
const RUNS_PER_SEED = 12;

const database = useTestDatabase();
useFixtureDatabase(database);

const combinedRefusals = new Set<AllowedRefusal>();
const combinedPostedKinds = new Set<IssueProductionKind>();

function coverageSteps(): SimStep[] {
  const base = {
    itemIndex: 0 as const,
    placeIndex: 0,
    keyIndex: 0,
    movementIndex: 0,
    whole: 5,
    fraction: 0,
  };
  return [
    { ...base, kind: 'receive', placeIndex: 1 },
    { ...base, kind: 'receive', placeIndex: 1, whole: 8 },
    { ...base, kind: 'reverse' },
    { ...base, kind: 'badReverse' },
    { ...base, kind: 'overdraw' },
    { ...base, kind: 'badPutAway' },
    { ...base, kind: 'opening', placeIndex: 0 },
  ];
}

describe('inventory simulation I1 I2 I3 I5', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  for (const seed of SIMULATION_SEEDS) {
    it(
      `INV-T33 TC1–TC4 seed ${seed} keeps I1 I2 I3 I5 and posts a reversal`,
      async () => {
        let reversalPosted = false;
        await fc.assert(
          fc.asyncProperty(
            fc.array(stepArbitrary, { minLength: 5, maxLength: 25 }),
            async (steps) => {
              await database.reset();
              unitCodeOf.clear();
              const world = await seedSimulationWorld();
              await runSimSequence(database, world, steps);
              await checkAllInvariants(database, clerk());
              if (world.reversalPosted) {
                reversalPosted = true;
              }
              for (const code of world.refusals) {
                combinedRefusals.add(code);
              }
              for (const kind of ISSUE_PRODUCTION_KINDS) {
                if (world.postedKinds.has(kind)) {
                  combinedPostedKinds.add(kind);
                }
              }
              return true;
            },
          ),
          {
            seed,
            numRuns: RUNS_PER_SEED,
            timeout: 90_000,
            verbose: true,
            endOnFailure: true,
          },
        );

        expect(reversalPosted, `seed ${seed} posted no reversal from random runs`).toBe(true);
      },
      120_000,
    );
  }

  it('INV-T33 TC5 across seeds sees each allowed refusal at least once', () => {
    expect(combinedRefusals.has('insufficient_stock')).toBe(true);
    expect(combinedRefusals.has('route_not_allowed')).toBe(true);
    expect(combinedRefusals.has('reversal_not_allowed')).toBe(true);
  });

  it('INV-T33b TC2 across seeds each issue and production step kind posts at least once', () => {
    for (const kind of ISSUE_PRODUCTION_KINDS) {
      expect(combinedPostedKinds.has(kind), `random runs never posted ${kind}`).toBe(true);
    }
  });

  it(
    'INV-T33 TC5b a fixed sequence reaches each refusal and keeps the invariants',
    async () => {
      const world = await seedSimulationWorld();
      for (const step of coverageSteps()) {
        await runSimStep(database, world, step);
      }
      await checkAllInvariants(database, clerk());
      expect(world.refusals.has('insufficient_stock')).toBe(true);
      expect(world.refusals.has('route_not_allowed')).toBe(true);
      expect(world.refusals.has('reversal_not_allowed')).toBe(true);
      expect(world.reversalPosted).toBe(true);
    },
    60_000,
  );
});
