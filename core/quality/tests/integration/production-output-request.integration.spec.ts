import { eq } from 'drizzle-orm';
import { qualityDecisionErrors, qualityStockKeyErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, expectPostgres } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { recordReceiptResultCommand } from '../../application/record-receipt-result';
import { countFirstPass } from '../../infra/measure-queries';
import { inspectionRequest } from '../../infra/schema';
import { clerk, refusalBody } from './capture-fixtures';
import { decideWith, decisionBodyAt } from './decide-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  outputBody,
  ports,
  requestBody,
  variant,
  variantsPort,
} from './request-fixtures';

const decisionBody = decisionBodyAt(1);

function readerOf(user = clerk(), branchId = branchOf(home(), 0).id): QualityReader {
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    branchId,
    ports: { ...ports, lookupVariants: variantsPort() },
  };
}

async function requestCount() {
  const rows = await asUser(database, clerk(), (tx) => tx.select().from(inspectionRequest));
  return rows.length;
}

describe('a request for what a production order made', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1482 TC1 opens with its own number and is no receipt on the worklist', async () => {
    const { data: created } = await create(clerk(), outputBody());

    const { rows } = await readWorklist(readerOf(), {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      requestId: created.requestId,
      number: 'INSP-00001',
      source: 'production_output',
      state: 'ready',
      variant: null,
      lot: { code: 'LOT-1' },
      receiptResult: null,
    });
    expect(rows[0]).not.toHaveProperty('receipt');
  });

  it('#1482 TC2 stores the variant of the item and lists it', async () => {
    await create(clerk(), outputBody({ variantId: variant.id }), {
      lookupVariants: variantsPort(),
    });

    const { rows } = await readWorklist(readerOf(), {});
    expect(rows[0]?.variant).toEqual({ id: variant.id, code: 'V-1', label: 'Large' });
  });

  it.each([
    ['belongs to another item', [{ ...variant, itemId: uuidv7() }]],
    ['is unknown', []],
    ['is inactive', [{ ...variant, active: false }]],
  ])('#1482 TC3 refuses a variant that %s and stores nothing', async (_case, known) => {
    await expect(
      create(clerk(), outputBody({ variantId: variant.id }), {
        lookupVariants: variantsPort(known),
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'variantId' }] });
    expect(await requestCount()).toBe(0);
  });

  it('#1482 TC3 names the port a host left out when a request names a variant', async () => {
    await expect(create(clerk(), outputBody({ variantId: variant.id }))).rejects.toThrow(
      'lookupVariants',
    );
  });

  it.each([
    ['production output', outputBody],
    ['a goods receipt', requestBody],
  ])('#1482 TC4 refuses stock that a request for %s already holds', async (_source, firstBody) => {
    const stockKeyId = uuidv7();
    await create(clerk(), firstBody({ stockKeyId }));

    const refusal = await refusalBody(
      create(
        clerk(),
        outputBody({
          stockKeyId,
          sourceDocument: {
            module: 'production',
            type: 'production_order',
            id: 'MO-1',
            lineId: 'L-4',
          },
        }),
      ),
    );

    expect(refusal).toMatchObject({ code: qualityStockKeyErrors.underInspection.code });
    expect(await requestCount()).toBe(1);
  });

  it('#1482 TC4 refuses to release a receipt while a production request holds the same stock', async () => {
    const stockKeyId = uuidv7();
    await create(clerk(), outputBody({ stockKeyId }));
    const { data: receiptRequest } = await create(clerk(), requestBody({ stockKeyId }));

    const refusal = await refusalBody(
      decideWith(fakeStatusPort(), decisionBody(receiptRequest.requestId)),
    );

    expect(refusal).toMatchObject({ code: qualityStockKeyErrors.underInspection.code });
  });

  it('#1482 TC1 takes no receipt result for a production order', async () => {
    await create(clerk(), outputBody());

    const refusal = await refusalBody(
      executeCommand(
        await callerOf(clerk()),
        recordReceiptResultCommand({ branchId: branchOf(home(), 0).id }),
        {
          commandId: uuidv7(),
          receipt: { module: 'production', type: 'production_order', id: 'MO-1' },
          verdict: 'fail',
          reasonCode: 'quality_fail',
          note: null,
        },
      ),
    );

    expect(refusal).toMatchObject({ code: qualityDecisionErrors.receiptNotFound.code });
  });

  it('#1482 TC5 hides the request from another tenant', async () => {
    await create(clerk(), outputBody());
    const neighbour = database.fixture.tenants[1];
    if (!neighbour) {
      throw new Error('the fixture needs two tenants');
    }

    // The home branch's id, so that only the tenant hides the row.
    const { rows } = await readWorklist(readerOf(neighbour.users.corporate), {});

    expect(rows).toEqual([]);
  });

  it('#1482 TC6 refuses an unknown source in the table', async () => {
    const { data: created } = await create(clerk(), outputBody());

    await expectPostgres('23514', () =>
      asUser(database, clerk(), (tx) =>
        tx
          .update(inspectionRequest)
          .set({ source: 'unknown_source' })
          .where(eq(inspectionRequest.id, created.requestId)),
      ),
    );
  });

  it('#1482 TC1 is not found by the receipt filter of the worklist', async () => {
    await create(clerk(), outputBody());

    const { rows } = await readWorklist(readerOf(), {
      receiptModule: 'production',
      receiptType: 'production_order',
      receiptId: 'MO-1',
    });

    expect(rows).toEqual([]);
  });

  it('#1482 TC1 does not count in the first-pass yield of what suppliers sent', async () => {
    const { id: branchId, companyId } = branchOf(home(), 0);
    const decide = decideDispositionCommand({
      branchId,
      companyId,
      businessDate: '2026-12-22',
      ports: fakeStatusPort(),
    });
    for (const body of [requestBody(), outputBody()]) {
      const { data: created } = await create(clerk(), { ...body, stockKeyId: uuidv7() });
      await executeCommand(await callerOf(clerk()), decide, decisionBody(created.requestId));
    }

    const counts = await asUser(database, clerk(), (tx) =>
      countFirstPass(tx, branchId, {
        current: { from: '2026-12-22', to: '2026-12-22' },
        previous: { from: '2026-12-21', to: '2026-12-21' },
      }),
    );

    expect(counts.current).toEqual({ passed: 1, decided: 1 });
  });
});
