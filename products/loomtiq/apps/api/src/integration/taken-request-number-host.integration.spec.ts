import 'reflect-metadata';
import { eq } from 'drizzle-orm';
import { bigint, pgSchema, text } from 'drizzle-orm/pg-core';
import { documentNumberErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import {
  draftFabricReceipt,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();

/** The counter columns of the series; the numbering package does not export its table. */
const seriesCounter = pgSchema('numbering').table('number_series', {
  documentType: text('document_type').notNull(),
  nextValue: bigint('next_value', { mode: 'number' }).notNull(),
});

/** The next inspection request gets the number of the seed's first one, as a clashing series would give it. */
async function rewindInspectionSeries({ seeded }: InspectionShift): Promise<void> {
  await withScopedTransaction(
    database.app,
    { tenantId: seeded.tenantId, userId: seeded.userId, assignment: { level: 'corporate' } },
    orgScopeResolver(database.app),
    (tx) =>
      tx
        .update(seriesCounter)
        .set({ nextValue: 1 })
        .where(eq(seriesCounter.documentType, 'inspection_request')),
  );
}

describe('a goods receipt whose inspection request gets a taken number', () => {
  const host = useInspectionHost(database);

  function readAsClerk<T>(shift: InspectionShift, path: string): Promise<T> {
    return host.step<T>(shift, { method: 'GET', path, bearer: shift.clerk });
  }

  it('#1118 TC1 refuses the confirm by number, keeps the receipt a draft and posts no stock', async () => {
    const shift = await host.startShift();
    const draft = await draftFabricReceipt(host, shift, '#1118 needs a seeded expected receipt');
    const stockBefore = await readAsClerk(shift, '/v1/inventory/stock');
    await rewindInspectionSeries(shift);

    const refused = await host.attempt(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}/confirm`,
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId: draft.goodsReceiptId,
        expectedVersion: draft.version,
      },
    });

    expect(refused).toMatchObject({
      status: 422,
      body: {
        code: documentNumberErrors.numberTaken.code,
        fields: [
          { field: 'number', message: expect.stringContaining('inspection_request INSP-00001') },
        ],
      },
    });
    expect(
      await readAsClerk(shift, `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}`),
    ).toMatchObject({ status: 'draft', version: draft.version });
    expect(await readAsClerk(shift, '/v1/inventory/stock')).toEqual(stockBefore);
  });
});
