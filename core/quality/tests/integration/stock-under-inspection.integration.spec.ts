import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { qualityStockKeyErrors, type CreateInspectionRequestInput } from '@loomtiq/contracts';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { DecisionRefusal } from '../../application/decision-refusal';
import { inspectionRequest } from '../../infra/schema';
import { decideWith, decisionBodyAt } from './decide-fixtures';
import {
  branchOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  requestBody,
  unitKeys,
} from './request-fixtures';

const decisionBody = decisionBodyAt(1);

function manualBody(overrides: Partial<CreateInspectionRequestInput> = {}) {
  return requestBody({ source: 'manual', sourceDocument: null, kind: 'ad_hoc', ...overrides });
}

function receiptLine(lineId: string) {
  return { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId };
}

/** A place port that answers only once `callCount` creates have asked, so they run side by side. */
function placePortThatWaitsFor(callCount: number) {
  let release: () => void = () => undefined;
  const allHere = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = 0;
  return async () => {
    waiting += 1;
    if (waiting === callCount) {
      release();
    }
    await allHere;
    return 'quality';
  };
}

function bodyOf(refusal: unknown) {
  if (!(refusal instanceof DecisionRefusal)) {
    throw new Error(`expected a refusal, got ${String(refusal)}`);
  }
  return refusal.toBody();
}

describe('a request on stock under inspection', () => {
  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
  });

  const clerk = () => home().users.corporate;

  function stored() {
    return asUser(database, clerk(), async (tx) => ({
      requests: await tx.select().from(inspectionRequest),
      auditRows: await tx.select().from(auditEntryProbe),
    }));
  }

  /** The refusal the create ends in, as the caller of the API reads it. */
  async function refusalBody(attempt: Promise<unknown>) {
    const refusal = await attempt.then(
      () => null,
      (error: unknown) => error,
    );
    return bodyOf(refusal);
  }

  function refusedOn(field: string, openRequestNumber: string) {
    const { code, message } = qualityStockKeyErrors.underInspection;
    return { code, message, fields: [{ field, message: `${message} ${openRequestNumber}` }] };
  }

  it('#1019 TC1 refuses a manual request on a key of an open request and stores nothing', async () => {
    const stockKeyId = uuidv7();
    await create(clerk(), requestBody({ stockKeyId }));
    const before = await stored();

    const refusal = await refusalBody(create(clerk(), manualBody({ stockKeyId })));

    expect(refusal).toEqual(refusedOn('stockKeyId', 'INSP-00001'));
    expect(await stored()).toEqual(before);
  });

  it('#1019 TC1 refuses the same key written in capitals', async () => {
    const stockKeyId = uuidv7();
    await create(clerk(), requestBody({ stockKeyId }));

    const refusal = await refusalBody(
      create(clerk(), manualBody({ stockKeyId: stockKeyId.toUpperCase() })),
    );

    expect(refusal).toEqual(refusedOn('stockKeyId', 'INSP-00001'));
  });

  it('#1019 TC1 refuses a manual request on one handling unit of an open request', async () => {
    const { stockKeys } = await createUnitRequest(clerk());
    const [heldUnit] = stockKeys;

    const refusal = await refusalBody(
      create(clerk(), manualBody({ stockKeyId: heldUnit?.stockKeyId })),
    );

    expect(refusal).toEqual(refusedOn('stockKeyId', 'INSP-00001'));
  });

  it('#1019 TC1 refuses a manual request of units when an open request holds one of them', async () => {
    const stockKeys = unitKeys();
    await create(clerk(), requestBody({ stockKeyId: stockKeys[1]?.stockKeyId }));

    const refusal = await refusalBody(create(clerk(), manualBody({ stockKeyId: null, stockKeys })));

    expect(refusal).toEqual(refusedOn('stockKeys', 'INSP-00001'));
  });

  it('#1019 TC2 takes a second goods receipt on the same key', async () => {
    const stockKeyId = uuidv7();
    await create(clerk(), requestBody({ stockKeyId, sourceDocument: receiptLine('L-1') }));
    await create(clerk(), requestBody({ stockKeyId, sourceDocument: receiptLine('L-2') }));

    const { requests } = await stored();
    expect(requests.map((request) => request.stockKeyId)).toEqual([stockKeyId, stockKeyId]);
  });

  it('#1019 TC3 takes a manual request on the key once the open request is decided', async () => {
    const stockKeyId = uuidv7();
    const { data: first } = await create(clerk(), requestBody({ stockKeyId }));
    await decideWith(fakeStatusPort(), decisionBody(first.requestId));

    const { data: second } = await create(clerk(), manualBody({ stockKeyId }));

    expect(second.state).toBe('ready');
  });

  it.each([
    ['is cancelled', () => ({ state: 'cancelled' })],
    ['belongs to another branch', () => ({ branchId: branchOf(home(), 1).id })],
  ])('#1019 TC3 takes a manual request when the other request %s', async (_case, changes) => {
    const stockKeyId = uuidv7();
    const { data: first } = await create(clerk(), requestBody({ stockKeyId }));
    await asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set(changes()).where(eq(inspectionRequest.id, first.requestId)),
    );

    const { data: second } = await create(clerk(), manualBody({ stockKeyId }));

    expect(second.state).toBe('ready');
  });

  it('#1019 TC4 lets exactly one of two manual requests at once take a free key', async () => {
    const stockKeyId = uuidv7();
    const lookupStockLocationType = placePortThatWaitsFor(2);

    const outcomes = await Promise.allSettled([
      create(clerk(), manualBody({ stockKeyId }), { lookupStockLocationType }),
      create(clerk(), manualBody({ stockKeyId }), { lookupStockLocationType }),
    ]);

    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(bodyOf(refused[0]?.reason)).toEqual(refusedOn('stockKeyId', 'INSP-00001'));
    expect((await stored()).requests).toHaveLength(1);
  });

  it('#1019 TC4 answers a request sent twice at once with the one that was stored', async () => {
    const body = manualBody({ stockKeyId: uuidv7() });

    const [first, second] = await Promise.all([create(clerk(), body), create(clerk(), body)]);

    expect(second.data).toEqual(first.data);
    expect((await stored()).requests).toHaveLength(1);
  });
});
