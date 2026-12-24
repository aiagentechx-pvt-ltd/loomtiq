import fc from 'fast-check';
import { useTestDatabase } from '@loomtiq/testing';
import { clerk, unitCodeOf, useFixtureDatabase } from '../inventory-fixtures';
import { assertBalanceMapUnchanged, checkAllInvariants } from './invariants';
import {
  attachForeignSeed,
  balancesOfUser,
  replayStepArbitrary,
  runSimSequence,
  seedForeignTenantStock,
  seedSimulationWorld,
  tenantVisibleIds,
  type ForeignTenantSeed,
  type SimStep,
} from './simulation-steps';

/** Own seeds so INV-T33's 12 runs per seed stay untouched (planner notes). */
const REPLAY_SEEDS = [401, 502, 603] as const;
/** Shorter than INV-T33: each success is replayed twice (I6). */
const RUNS_PER_SEED = 4;

const database = useTestDatabase();
useFixtureDatabase(database);

/**
 * Fixed prefix so every seed hits an opposing concurrent pair and a foreign attempt.
 * Two openings of one item in two storage places make a counterpart certain.
 */
function replayCoveragePrefix(): SimStep[] {
  return [
    {
      kind: 'opening',
      itemIndex: 0,
      placeIndex: 0,
      keyIndex: 0,
      movementIndex: 0,
      whole: 12,
      fraction: 0,
    },
    {
      kind: 'opening',
      itemIndex: 0,
      placeIndex: 1,
      keyIndex: 0,
      movementIndex: 0,
      whole: 12,
      fraction: 0,
    },
    {
      kind: 'concurrentPair',
      itemIndex: 0,
      placeIndex: 0,
      keyIndex: 0,
      movementIndex: 0,
      whole: 3,
      fraction: 0,
    },
    {
      kind: 'foreignKey',
      itemIndex: 0,
      placeIndex: 0,
      keyIndex: 0,
      movementIndex: 0,
      whole: 2,
      fraction: 0,
    },
  ];
}

function idsOverlap(visible: readonly string[], foreign: readonly string[]): string | undefined {
  const foreignSet = new Set(foreign);
  return visible.find((id) => foreignSet.has(id));
}

function assertTenantASeesNoneOfB(
  visible: Awaited<ReturnType<typeof tenantVisibleIds>>,
  seed: ForeignTenantSeed,
): void {
  const leakedMovement = idsOverlap(visible.movements, seed.movementIds);
  if (leakedMovement !== undefined) {
    throw new Error(`I7 tenant A saw foreign movement ${leakedMovement}`);
  }
  const leakedLineMovement = idsOverlap(visible.movementLineMovementIds, seed.movementIds);
  if (leakedLineMovement !== undefined) {
    throw new Error(`I7 tenant A saw foreign movement ${leakedLineMovement} on a movement line`);
  }
  const leakedEvent = idsOverlap(visible.eventMovementIds, seed.movementIds);
  if (leakedEvent !== undefined) {
    throw new Error(`I7 tenant A saw an event of foreign movement ${leakedEvent}`);
  }
  const leakedKey = idsOverlap(visible.stockKeys, seed.stockKeyIds);
  if (leakedKey !== undefined) {
    throw new Error(`I7 tenant A saw foreign stock key ${leakedKey}`);
  }
  const leakedBalance = idsOverlap(visible.balances, seed.stockKeyIds);
  if (leakedBalance !== undefined) {
    throw new Error(`I7 tenant A saw foreign balance key ${leakedBalance}`);
  }
}

describe('inventory simulation I6 I7 concurrent', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  for (const seed of REPLAY_SEEDS) {
    it(
      `INV-T34 TC1–TC5b seed ${seed} replays, hides tenant B and keeps opposing pairs safe`,
      async () => {
        let foreignRefused = false;
        let concurrentPosted = false;
        let opposingPairPosted = false;

        await fc.assert(
          fc.asyncProperty(
            fc.array(replayStepArbitrary, { minLength: 4, maxLength: 12 }),
            async (steps) => {
              await database.reset();
              unitCodeOf.clear();
              const foreign = await seedForeignTenantStock(database);
              const world = await seedSimulationWorld();
              world.replayEnabled = true;
              attachForeignSeed(world, foreign);

              await runSimSequence(database, world, [...replayCoveragePrefix(), ...steps]);
              await checkAllInvariants(database, clerk());

              assertTenantASeesNoneOfB(await tenantVisibleIds(database, clerk()), foreign);
              assertBalanceMapUnchanged(
                foreign.balances,
                await balancesOfUser(database, foreign.clerk),
                'tenant B',
              );

              if (world.foreignRefused) {
                foreignRefused = true;
              }
              if (world.concurrentPosted) {
                concurrentPosted = true;
              }
              if (world.opposingPairPosted) {
                opposingPairPosted = true;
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

        expect(foreignRefused, `seed ${seed} never refused a foreign id`).toBe(true);
        expect(concurrentPosted, `seed ${seed} never posted a concurrent pair`).toBe(true);
        expect(opposingPairPosted, `seed ${seed} never posted an opposing concurrent pair`).toBe(
          true,
        );
      },
      120_000,
    );
  }
});
