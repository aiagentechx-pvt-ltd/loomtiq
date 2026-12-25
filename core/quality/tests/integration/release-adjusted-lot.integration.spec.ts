import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { inspectionRequest } from '../../infra/schema';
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
  variant,
  variantsPort,
} from './request-fixtures';

const OTHER_VARIANT = { ...variant, id: uuidv7(), code: 'V-2' };
const WAIT_MS = 250;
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

/** Another line of the order: a part of the lot that is held at another place. */
const partElsewhere = (overrides: RequestOverrides = {}) =>
  outputBody({
    stockKeyId: uuidv7(),
    sourceDocument: { ...ORDER, lineId: 'L-5' },
    ...overrides,
  });

async function requestIdOf(body: unknown): Promise<string> {
  const { data: created } = await create(clerk(), body, {
    lookupVariants: variantsPort([variant, OTHER_VARIANT]),
  });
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
  async function adjustedLot(overrides: RequestOverrides = {}): Promise<void> {
    const requestId = await requestIdOf(outputBody(overrides));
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
    const openPart = await requestIdOf(partElsewhere());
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

  it('#1652 TC1 does not release a part that passed before the lot was adjusted', async () => {
    const part = await requestIdOf(partElsewhere());
    const version = await judgeLot(part, 'pass');
    await adjustedLot();

    await expect(decideWith(status, decisionBodyAt(version)(part))).rejects.toMatchObject(
      NOT_INSPECTED,
    );
  });

  it('#1652 TC2 does not release its stock key through a received lot that passed before', async () => {
    const adjusted = await requestIdOf(outputBody());
    const received = await requestIdOf(
      fixtureRequestBody({ stockKeyId: HELD_KEY, lot: lotCalled('LOT-2') }),
    );
    const version = await judgeLot(received, 'pass');
    await decideWith(status, decisionBody(adjusted, { action: 'adjust' }));

    await expect(decideWith(status, decisionBodyAt(version)(received))).rejects.toMatchObject(
      NOT_INSPECTED,
    );
  });

  it('#1652 TC3 releases a part that was requested before the lot was adjusted and passed after it', async () => {
    const part = await requestIdOf(partElsewhere());
    await adjustedLot();
    const version = await judgeLot(part, 'pass');

    const { data: decided } = await decideWith(status, decisionBodyAt(version)(part));

    expect(decided.state).toBe('posted');
  });

  it.each([
    ['the same lot code of another variant', () => partElsewhere({ variantId: OTHER_VARIANT.id })],
    ['a received lot with the same code', () => fixtureRequestBody({ stockKeyId: uuidv7() })],
  ])('#1652 TC5 releases %s without an inspection', async (_name, bodyOf) => {
    await adjustedLot({ variantId: variant.id });
    const requestId = await requestIdOf(bodyOf());

    const { data: decided } = await decideWith(status, decisionBody(requestId));

    expect(decided.state).toBe('posted');
  });

  it.each([
    ['names no variant', {}],
    [
      'names the variant and cites the order',
      { sourceDocument: { ...ORDER, lineId: null }, variantId: variant.id },
    ],
  ])(
    '#1652 TC2 does not release it elsewhere through a manual request that %s',
    async (_name, overrides) => {
      await adjustedLot({ variantId: variant.id });
      const requestId = await requestIdOf(manualRequest({ stockKeyId: uuidv7(), ...overrides }));

      await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(
        NOT_INSPECTED,
      );
    },
  );

  it('#1652 TC2 does not release it through a manual request without a variant after another variant was released', async () => {
    await adjustedLot({ variantId: variant.id });
    const otherVariant = await requestIdOf(partElsewhere({ variantId: OTHER_VARIANT.id }));
    await decideWith(status, decisionBody(otherVariant));
    const requestId = await requestIdOf(manualRequest({ stockKeyId: uuidv7() }));

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC2 does not release it elsewhere under a variant the adjusted request left out', async () => {
    await adjustedLot();
    const requestId = await requestIdOf(partElsewhere({ variantId: variant.id }));

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  it('#1652 TC1 does not release it because a received lot with the same code was released', async () => {
    await adjustedLot();
    const received = await requestIdOf(fixtureRequestBody({ stockKeyId: uuidv7() }));
    await decideWith(status, decisionBody(received));
    const requestId = await requestIdOf(partElsewhere());

    await expect(decideWith(status, decisionBody(requestId))).rejects.toMatchObject(NOT_INSPECTED);
  });

  describe('while another decision on the lot is waiting', () => {
    const stateAfterWait = (decision: Promise<unknown>) =>
      Promise.race([
        decision.then(
          () => 'stored',
          () => 'refused',
        ),
        delay(WAIT_MS, 'waiting'),
      ]);

    /** Keeps the request locked, as a command that works on it does, until `whileLocked` is done. */
    const holding = (requestId: string, whileLocked: () => Promise<void>) =>
      asUser(database, clerk(), async (tx) => {
        await tx
          .select({ id: inspectionRequest.id })
          .from(inspectionRequest)
          .where(eq(inspectionRequest.id, requestId))
          .for('update');
        await whileLocked();
      });

    /** As a move to inspection does. A request made on a key under inspection is refused. */
    const moveOnto = (requestId: string, stockKeyId: string) =>
      asUser(database, clerk(), (tx) =>
        tx.update(inspectionRequest).set({ stockKeyId }).where(eq(inspectionRequest.id, requestId)),
      );

    it('#1652 TC1 a part is not released once an adjustment that came first is stored', async () => {
      const adjusted = await requestIdOf(outputBody());
      const part = await requestIdOf(partElsewhere());
      let adjustment: Promise<unknown> = Promise.resolve();
      let release: Promise<unknown> = Promise.resolve();

      await holding(adjusted, async () => {
        adjustment = decideWith(status, decisionBody(adjusted, { action: 'adjust' }));
        expect(await stateAfterWait(adjustment)).toBe('waiting');
        release = decideWith(status, decisionBody(part));
        expect(await stateAfterWait(release)).toBe('waiting');
      });

      await adjustment;
      await expect(release).rejects.toMatchObject(NOT_INSPECTED);
    });

    it('#1652 TC1 an adjustment that started before a release and is stored after it still counts', async () => {
      // Made first, so the adjustment waits for it before it locks what the release of the part needs.
      const otherLotOnKey = await requestIdOf(
        manualRequest({ stockKeyId: uuidv7(), lot: lotCalled('LOT-2') }),
      );
      const adjusted = await requestIdOf(outputBody());
      await moveOnto(otherLotOnKey, HELD_KEY);
      const part = await requestIdOf(partElsewhere());
      let adjustment: Promise<unknown> = Promise.resolve();

      await holding(otherLotOnKey, async () => {
        adjustment = decideWith(status, decisionBody(adjusted, { action: 'adjust' }));
        expect(await stateAfterWait(adjustment)).toBe('waiting');
        await decideWith(status, decisionBody(part));
      });
      await adjustment;
      const moved = await requestIdOf(
        partElsewhere({ sourceDocument: { ...ORDER, lineId: 'L-6' } }),
      );

      await expect(decideWith(status, decisionBody(moved))).rejects.toMatchObject(NOT_INSPECTED);
    });
  });
});
