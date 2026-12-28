import { eq } from 'drizzle-orm';
import { pgSchema, text } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { insertInspectionRequest } from '../../infra/request-repository';
import { dispositionLine } from '../../infra/result-schema';
import {
  disposition,
  inspection,
  inspectionRequest,
  inspectionSampleUnit,
  inspectionUnit,
} from '../../infra/schema';
import { seedUnit, STOCK_KEY, UNIT, type SeededUnit } from './inspection-fixtures';
import { branchOf, database, home, itemId, stampFor } from './request-fixtures';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

/** PostgreSQL's own list of indexes. */
const indexes = pgSchema('pg_catalog')
  .view('pg_indexes', { name: text('indexname'), definition: text('indexdef') })
  .existing();

type SampleRow = typeof inspectionSampleUnit.$inferInsert;

const JOINED = { entry: 'joined', origin: 'plan' } as const;
const TAKEN_OUT = {
  entry: 'taken_out',
  reasonCode: 'not_found',
  removedByName: 'Inspector A',
} as const;

async function addToSample(
  tx: AppDatabase,
  tenant: SeededTenant,
  entry: Pick<SeededUnit, 'branchId' | 'inspectionId' | 'unitId'> & Partial<SampleRow>,
): Promise<string> {
  const { unitId, ...rest } = entry;
  const [row] = await tx
    .insert(inspectionSampleUnit)
    .values({ ...stampInsert(stampFor(tenant)), ...JOINED, ...rest, inspectionUnitId: unitId })
    .returning({ id: inspectionSampleUnit.id });
  if (!row) {
    throw new Error('the sample row was not stored');
  }
  return row.id;
}

/** Only the columns the table has, so a seeded unit can be spread into a row. */
const unitOf = ({ branchId, inspectionId, unitId }: SeededUnit) => ({
  branchId,
  inspectionId,
  unitId,
});

defineAppendOnlyTenantIsolation({
  name: '#2047 TC1 quality.inspection_sample_unit',
  schema: 'quality',
  table: 'inspection_sample_unit',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    addToSample(tx, tenant, unitOf(await seedUnit(tx, tenant, 'SMP-1'))),
  readById: async (tx, id) =>
    (await tx.select().from(inspectionSampleUnit).where(eq(inspectionSampleUnit.id, id)))[0] ??
    null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(inspectionSampleUnit)
      .set({ origin: 'inspector' })
      .where(eq(inspectionSampleUnit.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await addToSample(tx, victim, unitOf(await seedUnit(tx, victim, 'SMP-2')));
  },
});

describe('sampling tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const inSession = <T>(run: (tx: AppDatabase) => Promise<T>) =>
    asUser(database, home().users.corporate, run);
  const seed = async (number: string) =>
    unitOf(await inSession((tx) => seedUnit(tx, home(), number)));
  const add = (entry: Parameters<typeof addToSample>[2]) =>
    inSession((tx) => addToSample(tx, home(), entry));

  it.each(['plan', 'flag', 'failed_unit', 'inspector'] as const)(
    '#2047 TC2 stores a unit that joined by %s',
    async (origin) => {
      await expect(add({ ...(await seed('SMP-3')), origin })).resolves.toEqual(expect.any(String));
    },
  );

  it.each([
    ['no origin', { origin: null }],
    ['an unknown origin', { origin: 'guess' as 'plan' }],
    ['a reason code', { reasonCode: 'not_found' }],
    ['a person who took it out', { removedByName: 'Inspector A' }],
  ])('#2047 TC2 refuses a unit that joined with %s', async (_name, change) => {
    const unit = await seed('SMP-4');
    await expectPostgres(CHECK_VIOLATION, () => add({ ...unit, ...change }));
  });

  it('#2047 TC3 stores a unit taken out with the reason, after it joined', async () => {
    const unit = await seed('SMP-5');
    await add(unit);
    await add({ ...unit, ...TAKEN_OUT, origin: null });
    const rows = await inSession((tx) => tx.select().from(inspectionSampleUnit));
    expect(rows.map((row) => row.entry).sort()).toEqual(['joined', 'taken_out']);
  });

  it.each([
    ['no reason', { reasonCode: null }],
    ['no person', { removedByName: null }],
    ['an origin', { origin: 'plan' as const }],
    ['an unknown entry', { entry: 'lost' as 'taken_out' }],
  ])('#2047 TC3 refuses a unit taken out with %s', async (_name, change) => {
    const unit = await seed('SMP-6');
    await expectPostgres(CHECK_VIOLATION, () =>
      add({ ...unit, ...TAKEN_OUT, origin: null, ...change }),
    );
  });

  it.each([
    ['joined', {}],
    ['taken out', { ...TAKEN_OUT, origin: null }],
  ])('#2047 TC3 refuses a unit %s twice', async (_name, entry) => {
    const unit = await seed('SMP-7');
    await add({ ...unit, ...entry });
    await expectPostgres(UNIQUE_VIOLATION, () => add({ ...unit, ...entry }));
  });

  it('#2047 TC4 refuses a unit of another inspection', async () => {
    const unit = await seed('SMP-8');
    const other = await seed('SMP-9');
    await expectPostgres(FOREIGN_KEY_VIOLATION, () => add({ ...unit, unitId: other.unitId }));
  });

  describe('a decision', () => {
    async function decide(number: string, decision: { action: string; furtherUnits?: number }) {
      const seeded = await inSession((tx) => seedUnit(tx, home(), number));
      return inSession(async (tx) => {
        const base = { ...stampInsert(stampFor(home())), branchId: seeded.branchId };
        const dispositionId = uuidv7();
        await tx.insert(disposition).values({
          ...base,
          id: dispositionId,
          requestId: seeded.requestId,
          state: 'recorded',
          decidedByName: 'Inspector A',
          ...decision,
        });
        return { base, dispositionId };
      });
    }

    it.each([
      { action: 'inspect_more', furtherUnits: 1 },
      { action: 'release' },
      { action: 'reject' },
      { action: 'adjust' },
      { action: 'partial_release' },
    ])('#2047 TC5 TC6 stores %j', async (decision) => {
      await expect(decide('SMP-10', decision)).resolves.toBeDefined();
    });

    it.each([
      ['an unknown action', { action: 'found' }],
      ['inspect_more with no number', { action: 'inspect_more' }],
      ['inspect_more with 0 units', { action: 'inspect_more', furtherUnits: 0 }],
      ['a release with a number', { action: 'release', furtherUnits: 5 }],
    ])('#2047 TC5 TC6 refuses %s', async (_name, decision) => {
      await expectPostgres(CHECK_VIOLATION, () => decide('SMP-11', decision));
    });

    it('#2047 TC5 stores inspect_more on a line and refuses an unknown action there', async () => {
      const { base, dispositionId } = await decide('SMP-12', {
        action: 'inspect_more',
        furtherUnits: 1,
      });
      const addLine = (action: string) =>
        inSession((tx) =>
          tx.insert(dispositionLine).values({
            ...base,
            dispositionId,
            stockKeyId: action,
            handlingUnitCode: 'HU-1',
            action,
            quantityValue: '1',
            quantityUnit: UNIT,
          }),
        );
      await addLine('inspect_more');
      await expectPostgres(CHECK_VIOLATION, () => addLine('found'));
    });
  });

  describe('requests of one source line', () => {
    const SOURCE = { sourceModule: 'purchasing', sourceType: 'goods_receipt', sourceId: 'GR-1' };

    function request(number: string, change: Partial<typeof inspectionRequest.$inferInsert> = {}) {
      return inSession((tx) =>
        insertInspectionRequest(tx, stampFor(home()), {
          id: uuidv7(),
          branchId: branchOf(home(), 0).id,
          number,
          kind: 'incoming',
          source: 'goods_receipt',
          ...SOURCE,
          sourceLineId: 'L-1',
          itemId,
          lotCode: 'LOT',
          lotValue: '1',
          lotUnit: UNIT,
          priority: 'normal',
          state: 'ready',
          ...change,
        }),
      );
    }

    it('#2047 TC7 lets only a request that follows another share the line', async () => {
      await request('SRC-1');
      await expectPostgres(UNIQUE_VIOLATION, () => request('SRC-2'));
      await expect(request('SRC-3', { previousRequestId: uuidv7() })).resolves.toBeUndefined();
    });

    it('#2047 TC7 leaves requests with no source line alone', async () => {
      await request('SRC-4', { sourceLineId: null });
      await expect(request('SRC-5', { sourceLineId: null })).resolves.toBeUndefined();
    });
  });

  it('#2047 TC8 has an index for the releases of a receipt that does not ask for a first request', async () => {
    const [found] = await inSession((tx) =>
      tx.select().from(indexes).where(eq(indexes.name, 'inspection_request_source_idx')),
    );
    expect(found?.definition).toContain('(tenant_id, source_module, source_type, source_id)');
    expect(found?.definition).toContain('WHERE (source_line_id IS NOT NULL)');
  });

  it('#2047 TC9 keeps no plan and no pieces on rows that state none, and refuses 0 pieces', async () => {
    const { inspectionId, unitId } = await seed('SMP-13');
    const [stored] = await inSession((tx) =>
      tx
        .select({
          samplingSnapshot: inspection.samplingSnapshot,
          piecesChecked: inspectionUnit.piecesChecked,
          stockKeyId: inspectionUnit.stockKeyId,
        })
        .from(inspectionUnit)
        .innerJoin(inspection, eq(inspection.id, inspectionUnit.inspectionId))
        .where(eq(inspection.id, inspectionId)),
    );
    expect(stored).toEqual({ samplingSnapshot: null, piecesChecked: null, stockKeyId: STOCK_KEY });
    const setPieces = (piecesChecked: number) =>
      inSession((tx) =>
        tx.update(inspectionUnit).set({ piecesChecked }).where(eq(inspectionUnit.id, unitId)),
      );
    await expect(setPieces(1)).resolves.toBeDefined();
    await expectPostgres(CHECK_VIOLATION, () => setPieces(0));
  });
});
