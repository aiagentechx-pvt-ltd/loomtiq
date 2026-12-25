import { uuidv7 } from '@loomtiq/db';
import { clerk } from './capture-fixtures';
import { decideWith, decisionBodyAt, judgeLot } from './decide-fixtures';
import {
  branchOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  outputBody as fixtureOutputBody,
  requestBody as fixtureRequestBody,
  unitKeys,
} from './request-fixtures';

const decisionBody = decisionBodyAt(1);
const NOT_INSPECTED = {
  fields: [
    {
      field: 'action',
      message: expect.stringContaining('was held for an adjustment. Inspect it again'),
    },
  ],
};

type RequestOverrides = Parameters<typeof fixtureOutputBody>[0];

/** Where the lot is held. Inventory takes only real ids for a posting. */
const HELD_KEY = uuidv7();
const outputBody = (overrides: RequestOverrides = {}) =>
  fixtureOutputBody({ stockKeyId: HELD_KEY, ...overrides });

const ORDER = { module: 'production', type: 'production_order', id: 'MO-1' };
const lotCalled = (lotCode: string) => ({ ...fixtureRequestBody().lot, lotCode });

/** The next line of the order, for more of the same lot on the same stock key. */
function nextOutput(overrides: RequestOverrides = {}) {
  return outputBody({
    sourceDocument: { ...ORDER, lineId: 'L-4' },
    ...overrides,
  });
}

const manualRequest = (overrides: RequestOverrides = {}) =>
  fixtureRequestBody({
    source: 'manual',
    sourceDocument: null,
    supplierId: null,
    stockKeyId: HELD_KEY,
    ...overrides,
  });

async function requestIdOf(body: unknown): Promise<string> {
  const { data: created } = await create(clerk(), body);
  return created.requestId;
}

describe('releasing a lot that was held for an adjustment', () => {
  const status = fakeStatusPort();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
  });

  /** Fails the lot of an order and decides it as adjust. */
  async function adjustedLot(): Promise<void> {
    const requestId = await requestIdOf(outputBody());
    const version = await judgeLot(requestId, 'fail');
    await decideWith(status, decisionBodyAt(version)(requestId, { action: 'adjust' }));
  }

  it.each([
    ['#1652 TC1 a new request of the order', nextOutput],
    ['#1652 TC2 a manual request', manualRequest],
  ])('%s does not release it without an inspection', async (_name, bodyOf) => {
    await adjustedLot();
    const requestId = await requestIdOf(bodyOf());

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
    expect(status.calls).toEqual([]);
  });

  it('#1652 TC1 does not release it after it moved to another place', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(nextOutput({ stockKeyId: uuidv7() }));

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC2 does not release its stock key under another lot code', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(
      manualRequest({
        stockKeyId: HELD_KEY.toUpperCase(),
        lot: lotCalled('LOT-RETYPED'),
      }),
    );

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC1 does not release it because another lot on its key was rejected meanwhile', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(nextOutput());
    const otherLot = await requestIdOf(fixtureRequestBody({ stockKeyId: HELD_KEY }));
    await decideWith(status, decisionBody(otherLot, { action: 'reject', reason: 'Torn' }));

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC1 does not release a part whose request was open before the lot was adjusted', async () => {
    const openPart = await requestIdOf(
      outputBody({
        stockKeyId: uuidv7(),
        sourceDocument: { ...ORDER, lineId: 'L-5' },
      }),
    );
    await adjustedLot();

    await expect(decideWith(status, decisionBody(openPart))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC1 does not release the rest of it after a part was rejected', async () => {
    await adjustedLot();
    const rejected = await requestIdOf(nextOutput());
    await decideWith(status, decisionBody(rejected, { action: 'reject', reason: 'Torn' }));
    const rest = await requestIdOf(manualRequest());

    await expect(decideWith(status, decisionBody(rest))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC2 does not release its handling units under another lot code', async () => {
    const units = { stockKeyId: null, stockKeys: unitKeys() };
    const adjusted = await requestIdOf(outputBody(units));
    await decideWith(status, decisionBody(adjusted, { action: 'adjust' }));
    const requestId = await requestIdOf(manualRequest({ ...units, lot: lotCalled('LOT-RETYPED') }));

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC3 releases it once the new request was inspected and passed', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(nextOutput());
    const version = await judgeLot(requestId, 'pass');

    const { data: decided } = await decideWith(status, decisionBodyAt(version)(requestId));

    expect(decided.state).toBe('posted');
  });

  it.each([
    ['rejects', { action: 'reject', reason: 'Beyond repair' }, 'posted'],
    ['adjusts again', { action: 'adjust' }, 'recorded'],
  ])('#1652 TC4 %s it without an inspection', async (_name, decision, state) => {
    await adjustedLot();
    const requestId = await requestIdOf(nextOutput());

    const { data: decided } = await decideWith(status, decisionBody(requestId, decision));

    expect(decided.state).toBe(state);
  });

  it('#1652 TC5 releases more of the lot without an inspection once it was released', async () => {
    await adjustedLot();
    const secondId = await requestIdOf(nextOutput());
    const version = await judgeLot(secondId, 'pass');
    await decideWith(status, decisionBodyAt(version)(secondId));
    const thirdId = await requestIdOf(manualRequest());

    const { data: decided } = await decideWith(status, decisionBody(thirdId));

    expect(decided.state).toBe('posted');
  });

  it('#1652 TC5 releases another lot of the item without an inspection', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(
      manualRequest({ stockKeyId: uuidv7(), lot: lotCalled('LOT-2') }),
    );

    const { data: decided } = await decideWith(status, decisionBody(requestId));

    expect(decided.state).toBe('posted');
  });
});
