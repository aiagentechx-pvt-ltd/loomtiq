import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
} from '@loomtiq/testing';
import { dispatch, dispatchLine } from '../../infra/schema';
import {
  branchOf,
  database,
  home,
  insertDispatch,
  insertLine,
  readLines,
  type NewDispatch,
  type NewDispatchLine,
} from './dispatch-fixture';

// FGD-T05 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'shipping.dispatch',
  schema: 'shipping',
  table: 'dispatch',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertDispatch(tx, tenant),
  readById: async (tx, id) =>
    (await tx.select().from(dispatch).where(eq(dispatch.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(dispatch)
        .set({ updatedBy: home().users.corporate.id })
        .where(eq(dispatch.id, id))
        .returning({ id: dispatch.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertDispatch(tx, victim);
  },
});

// FGD-T05 TC4: two-tenant isolation
defineAppendOnlyTenantIsolation({
  name: 'shipping.dispatch_line',
  schema: 'shipping',
  table: 'dispatch_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertLine(tx, tenant, { dispatchId: await insertDispatch(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(dispatchLine).where(eq(dispatchLine.id, id)))[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx.update(dispatchLine).set({ itemName: 'Changed' }).where(eq(dispatchLine.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertLine(tx, victim, { dispatchId: await insertDispatch(tx, victim) });
  },
});

const shippedAt = new Date('2026-12-21T10:00:00Z');
const shippedBy = { shippedAt, shippedById: uuidv7(), shippedByName: 'Guard A' };

describe('shipping dispatch tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const user = () => home().users.corporate;

  it('FGD-T05 TC2 reads two dispatches with unit and loose lines back with exact decimals', async () => {
    const unitId = uuidv7();
    const { first, second } = await asUser(database, user(), async (tx) => {
      const firstId = await insertDispatch(tx, home());
      await insertLine(tx, home(), {
        dispatchId: firstId,
        lineNumber: 1,
        quantityValue: '12.5',
        unitId,
        unitCode: 'PLT-0001',
        unitTypeKey: 'pallet',
        namedUnitId: unitId,
        namedUnitCode: 'PLT-0001',
      });
      await insertLine(tx, home(), {
        dispatchId: firstId,
        lineNumber: 2,
        quantityValue: '0.000001',
      });
      const secondId = await insertDispatch(tx, home(), {
        ...shippedBy,
        status: 'shipped',
        shipMovementId: uuidv7(),
        shipUnitsMovementId: uuidv7(),
      });
      await insertLine(tx, home(), {
        dispatchId: secondId,
        quantityValue: '1234567890123.456789',
        variantId: uuidv7(),
        variantCode: 'V1',
        variantLabel: 'Variant 1',
      });
      return { first: await readLines(tx, firstId), second: await readLines(tx, secondId) };
    });

    const byNumber = [...first].sort((left, right) => left.lineNumber - right.lineNumber);
    expect(byNumber.map((line) => line.quantityValue)).toEqual(['12.500000', '0.000001']);
    expect(byNumber[0]?.namedUnitCode).toBe('PLT-0001');
    expect(byNumber[1]?.unitId).toBeNull();
    expect(second.map((line) => line.quantityValue)).toEqual(['1234567890123.456789']);
  });

  const reasons: {
    name: string;
    sqlState: string;
    run: (tx: Parameters<typeof insertDispatch>[0]) => Promise<unknown>;
  }[] = [
    {
      name: 'a shipped dispatch with none of the movement ids',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { ...shippedBy, status: 'shipped' }),
    },
    {
      name: 'a ready dispatch that already has a movement id',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { shipMovementId: uuidv7() }),
    },
    {
      name: 'a cancelled dispatch that has a movement id',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { status: 'cancelled', shipMovementId: uuidv7() }),
    },
    {
      name: '#462 TC2 an empty delivery note',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { deliveryNoteRef: '' }),
    },
    {
      name: '#462 TC2 a delivery note over 100 characters',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { deliveryNoteRef: 'D'.repeat(101) }),
    },
    {
      name: '#463 TC3 an empty lot',
      sqlState: '23514',
      run: async (tx) => {
        const dispatchId = await insertDispatch(tx, home());
        return insertLine(tx, home(), { dispatchId, lotCode: '' });
      },
    },
    {
      name: 'a pass code without dp-',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { passCode: `gp-${uuidv7()}` }),
    },
    {
      name: 'a status that is not ready, shipped or cancelled',
      sqlState: '23514',
      run: (tx) => insertDispatch(tx, home(), { status: 'draft' }),
    },
  ];

  it.each(reasons)('FGD-T05 TC3 refuses $name', async ({ sqlState, run }) => {
    await expectPostgres(sqlState, () => asUser(database, user(), run));
  });

  it('FGD-T05 TC3 refuses a second dispatch with the same number, pass number or pass code', async () => {
    const taken: NewDispatch = {
      number: 'DSP-90001',
      passNumber: 'GP-90001',
      passCode: 'dp-0a1b2c3d-0000-4000-8000-000000000001',
    };
    await asUser(database, user(), (tx) => insertDispatch(tx, home(), taken));

    for (const repeated of [
      { number: taken.number },
      { passNumber: taken.passNumber },
      { passCode: taken.passCode },
    ]) {
      await expectPostgres('23505', () =>
        asUser(database, user(), (tx) => insertDispatch(tx, home(), repeated)),
      );
    }
  });

  const lineReasons: { name: string; sqlState: string; line: NewDispatchLine }[] = [
    { name: 'a quantity of 0', sqlState: '23514', line: { quantityValue: '0' } },
    {
      name: 'a unit snapshot with a code but no type',
      sqlState: '23514',
      line: { unitId: uuidv7(), unitCode: 'PLT-0001', unitTypeKey: null },
    },
    {
      name: 'a variant id without a label',
      sqlState: '23514',
      line: { variantId: uuidv7(), variantCode: 'V1', variantLabel: null },
    },
    {
      name: 'a named unit with no unit holding the key',
      sqlState: '23514',
      line: { namedUnitId: uuidv7(), namedUnitCode: 'PLT-0001' },
    },
    {
      name: 'a named unit id without its code',
      sqlState: '23514',
      line: { namedUnitId: uuidv7(), namedUnitCode: null },
    },
    { name: 'a line number of 0', sqlState: '23514', line: { lineNumber: 0 } },
    {
      name: 'a quantity unit that is not a unit code',
      sqlState: '23514',
      line: { quantityUnit: 'a b' },
    },
  ];

  it.each(lineReasons)('FGD-T05 TC3 refuses $name', async ({ sqlState, line }) => {
    await expectPostgres(sqlState, () =>
      asUser(database, user(), async (tx) => {
        await insertLine(tx, home(), { ...line, dispatchId: await insertDispatch(tx, home()) });
      }),
    );
  });

  it('FGD-T05 TC3 refuses a repeated stock key or line number on one dispatch', async () => {
    const stockKeyId = uuidv7();
    const dispatchId = await asUser(database, user(), async (tx) => {
      const id = await insertDispatch(tx, home());
      await insertLine(tx, home(), { dispatchId: id, lineNumber: 1, stockKeyId });
      return id;
    });

    await expectPostgres('23505', () =>
      asUser(database, user(), (tx) =>
        insertLine(tx, home(), { dispatchId, lineNumber: 2, stockKeyId }),
      ),
    );
    await expectPostgres('23505', () =>
      asUser(database, user(), (tx) => insertLine(tx, home(), { dispatchId, lineNumber: 1 })),
    );
  });

  it('FGD-T05 TC3 refuses a line for a dispatch of another branch', async () => {
    const dispatchId = await asUser(database, user(), (tx) => insertDispatch(tx, home()));
    const otherBranch = home().branches.find((branch) => branch.id !== branchOf(home()));
    if (!otherBranch) {
      throw new Error('the fixture needs a tenant with two branches');
    }

    await expectPostgres('23503', () =>
      asUser(database, user(), (tx) =>
        insertLine(tx, home(), { dispatchId, branchId: otherBranch.id }),
      ),
    );
  });

  it('FGD-T05 TC3 refuses an update or a delete of a line', async () => {
    const lineId = await asUser(database, user(), async (tx) =>
      insertLine(tx, home(), { dispatchId: await insertDispatch(tx, home()) }),
    );

    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) =>
        tx.update(dispatchLine).set({ quantityValue: '2' }).where(eq(dispatchLine.id, lineId)),
      ),
    );
    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) => tx.delete(dispatchLine).where(eq(dispatchLine.id, lineId))),
    );
  });
});
