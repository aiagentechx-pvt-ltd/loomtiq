import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readInScope } from '../../application/read-deps';
import {
  classifyStockState,
  unclassifiedStateKey,
  type StockStateRule,
} from '../../domain/stock-state';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance } from '../../infra/schema';
import { pageStockKeyIds } from '../../infra/stock-queries';
import {
  branchId,
  clerk,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';
import { countingReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const PAGE_SIZE = 50;
const ITEM_COUNT = 6;

/** No rule matches everything, so some keys stay unclassified. */
const rules: readonly StockStateRule[] = [
  {
    stateKey: 'state_review',
    statuses: ['quality_hold'],
    statusReasons: ['awaiting_review'],
    locationTypes: ['quality'],
  },
  { stateKey: 'state_dock', locationTypes: ['receiving'] },
  { stateKey: 'state_open', statuses: ['available', 'quality_hold', 'damaged'] },
  { stateKey: 'state_stopped', statuses: ['blocked'], locationTypes: ['storage'] },
];

const locationTypes = ['storage', 'staging', 'receiving', 'quality'] as const;

const statusCases = [
  { status: 'available', statusReason: null },
  { status: 'quality_hold', statusReason: 'awaiting_review' },
  { status: 'quality_hold', statusReason: null },
  { status: 'blocked', statusReason: null },
  { status: 'damaged', statusReason: null },
] as const;

interface SeededKey {
  id: string;
  locationType: string;
  status: (typeof statusCases)[number]['status'];
  statusReason: string | null;
}

/** Six items, four places and five status cases: 120 keys with stock. */
async function seedKeys(): Promise<SeededKey[]> {
  const itemIds: string[] = [];
  for (let count = 0; count < ITEM_COUNT; count += 1) {
    itemIds.push(await seedItem({ unit: 'KGM' }));
  }
  const places = await Promise.all(
    locationTypes.map(async (locationType) => ({
      locationType,
      locationId: await seedLocation(locationType),
    })),
  );
  const actor = clerk();
  return asUser(database, actor, async (tx) => {
    const keys: SeededKey[] = [];
    for (const itemId of itemIds) {
      for (const place of places) {
        for (const statusCase of statusCases) {
          const { id } = await internStockKey(
            tx,
            writeStamp(actor),
            availableOwnKey({
              branchId: branchId(),
              itemId,
              locationId: place.locationId,
              ...statusCase,
            }),
          );
          await tx.insert(balance).values({
            tenantId: actor.tenantId,
            branchId: branchId(),
            stockKeyId: id,
            qtyBase: '1',
            createdBy: actor.id,
            updatedBy: actor.id,
          });
          keys.push({ id, locationType: place.locationType, ...statusCase });
        }
      }
    }
    return keys;
  });
}

function expectedIds(keys: readonly SeededKey[], stateKey: string): string[] {
  return keys
    .filter((key) => classifyStockState(rules, key) === stateKey)
    .map((key) => key.id)
    .sort();
}

async function pagedIds(stateKey: string): Promise<string[]> {
  const ids: string[] = [];
  let afterId: string | undefined;
  for (;;) {
    const page = await asUser(database, clerk(), (tx) =>
      pageStockKeyIds(tx, { state: { rules, stateKey }, afterId, limit: PAGE_SIZE }),
    );
    ids.push(...page);
    if (page.length < PAGE_SIZE) {
      return ids;
    }
    afterId = page[page.length - 1];
  }
}

describe('PERF-T08 stock state filter', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it.each([...rules.map((rule) => rule.stateKey), unclassifiedStateKey])(
    'PERF-T08 TC1 the state filter in SQL lists the same keys as the classification (%s)',
    async (stateKey) => {
      const keys = await seedKeys();
      expect(keys).toHaveLength(ITEM_COUNT * locationTypes.length * statusCases.length);
      const expected = expectedIds(keys, stateKey);
      expect(expected.length).toBeGreaterThan(0);

      expect(await pagedIds(stateKey)).toEqual(expected);
    },
  );

  it('PERF-T08 TC1 a state no rule names lists nothing', async () => {
    await seedKeys();

    expect(await pagedIds(`state_${uuidv7().slice(-6)}`)).toEqual([]);
  });

  it('PERF-T08 TC2 a page of one state takes one query with a limit', async () => {
    const keys = await seedKeys();
    expect(expectedIds(keys, 'state_open').length).toBeGreaterThan(PAGE_SIZE);
    const counting = countingReaderOf(database, clerk());
    try {
      await readInScope(counting.reader, () => Promise.resolve());
      const scopeStatements = counting.statements();

      const page = await readInScope(counting.reader, (tx) =>
        pageStockKeyIds(tx, { state: { rules, stateKey: 'state_open' }, limit: PAGE_SIZE + 1 }),
      );

      expect(page).toHaveLength(PAGE_SIZE + 1);
      expect(counting.statements() - scopeStatements).toBe(scopeStatements + 1);
    } finally {
      await counting.end();
    }
  });
});
