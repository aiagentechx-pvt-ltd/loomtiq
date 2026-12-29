import { productionOrderPageSchema, productionOrderSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import type { ProductionPorts } from '../../index';
import {
  finishLines,
  floor,
  kilograms,
  releaseWithStockAtTheLine,
  reportBody,
  storedLines,
} from './floor-command-fixture';
import { INVENTORY_KEYS, TODAY } from './inventory-fixture';
import { branchOf } from './order-fixture';
import { nextStep, planner, publish, releaseNewOrder, saveDraft } from './order-command-fixture';
import { pieces, releasePackedOrder } from './packed-order-fixture';
import { REQUEST_KEY, wiredToQuality } from './quality-fixture';
import {
  ALL_KEYS,
  author,
  byPercentage,
  byQuantity,
  colleague,
  items,
  orders,
  recipes,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database, home, otherTenant } from './recipe-fixture';
import { putDown, stockAt, trackByLot } from './stock-fixture';

let wired: Awaited<ReturnType<typeof wiredToQuality>>;
let counting: CountingDatabase;

const allKeys = [...ALL_KEYS, ...INVENTORY_KEYS, REQUEST_KEY];
const supervisor = () => requestBy(author(), allKeys);

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  wired = await wiredToQuality([]);
  await trackByLot(items.made.id);
});

const listed = async (query: object = {}, db?: AppDatabase) => {
  const reply = await orders(wired.ports, db).list(planner(), query);
  return productionOrderPageSchema.parse(reply.data);
};

const opened = async (orderId: string, ports: ProductionPorts = wired.ports, db?: AppDatabase) => {
  const reply = await orders(ports, db).detail(planner(), { orderId });
  return productionOrderSchema.parse(reply.data);
};

const idsOf = ({ rows }: { rows: readonly { orderId: string }[] }) =>
  rows.map(({ orderId }) => orderId);

const report = (orderId: string, ...lines: readonly object[]) =>
  floor(wired.ports).reportOutput(supervisor(), reportBody(orderId, lines));

const made = (change: object = {}) => ({
  kind: 'made',
  itemId: items.made.id,
  quantity: kilograms('500'),
  toLocationId: wired.storeId,
  lotCode: 'LOT_A',
  ...change,
});

describe('the order list', () => {
  it('#1515 TC1 shows number, item, quantity, status and needed-by', async () => {
    const { recipeVersionId } = await publish();
    const released = await saveDraft(wired, { recipeVersionId });
    await orders(wired.ports).release(planner(), released);
    const draft = await saveDraft(wired, { recipeVersionId });
    const shown = {
      item: { id: items.made.id, code: 'MADE', name: 'Item MADE' },
      variant: null,
      quantity: kilograms('1000'),
      neededBy: '2027-01-15',
    };
    expect(await listed()).toEqual({
      rows: [
        { ...shown, orderId: draft.orderId, number: null, status: 'draft' },
        { ...shown, orderId: released.orderId, number: 'PO-00001', status: 'released' },
      ],
      nextPageToken: null,
    });
  });

  it('#1515 TC1 filters by status, by number and by the date it is needed', async () => {
    const { recipeVersionId } = await publish();
    const early = await saveDraft(wired, { recipeVersionId, neededBy: '2027-01-12' });
    const late = await saveDraft(wired, { recipeVersionId, neededBy: '2027-01-20' });
    await orders(wired.ports).release(planner(), late);
    expect(idsOf(await listed({ status: 'draft' }))).toEqual([early.orderId]);
    expect(idsOf(await listed({ number: 'PO-00001' }))).toEqual([late.orderId]);
    expect(idsOf(await listed({ neededTo: '2027-01-12' }))).toEqual([early.orderId]);
    expect(idsOf(await listed({ neededFrom: '2027-01-13' }))).toEqual([late.orderId]);
    expect(idsOf(await listed({ neededFrom: '2027-01-12', neededTo: '2027-01-20' }))).toEqual([
      late.orderId,
      early.orderId,
    ]);
  });

  it('#1515 pages through every order once', async () => {
    const { recipeVersionId } = await publish();
    const drafts: string[] = [];
    for (let created = 0; created < 3; created += 1) {
      drafts.unshift((await saveDraft(wired, { recipeVersionId })).orderId);
    }
    const first = await listed({ pageSize: 2 });
    const second = await listed({ pageSize: 2, pageToken: first.nextPageToken });
    expect([...idsOf(first), ...idsOf(second)]).toEqual(drafts);
    expect(second.nextPageToken).toBeNull();
  });

  it('#1515 TC7 shows another tenant nothing, and neither another branch', async () => {
    const { body } = await releaseNewOrder(wired);
    const otherBranch = home().branches.find(({ id }) => id !== branchOf(home()));
    const elsewhere = [
      requestBy(otherTenant().users.corporate),
      requestBy(author(), ALL_KEYS, otherBranch?.id ?? null),
    ];
    for (const request of elsewhere) {
      const reply = await orders(wired.ports).list(request, {});
      expect(reply.data.rows).toEqual([]);
      expect(
        await refusalOf(orders(wired.ports).detail(request, { orderId: body.orderId })),
      ).toMatchObject({ code: 'order_not_found' });
    }
  });

  it('#1515 TC7 takes as many statements for four orders as for one', async () => {
    const statementsForList = async () => {
      counting.reset();
      await listed({}, counting.db);
      return counting.statements();
    };
    const { recipeVersionId } = await publish();
    await saveDraft(wired, { recipeVersionId });
    const forOne = await statementsForList();
    for (let more = 0; more < 3; more += 1) {
      await saveDraft(wired, { recipeVersionId });
    }
    expect(await statementsForList()).toBe(forOne);
  });
});

describe('a draft order', () => {
  it('#1515 TC6 previews the scaled lines, the residue and the outputs', async () => {
    const { recipeVersionId, recipeId } = await publish();
    const { orderId } = await saveDraft(wired, { recipeVersionId });
    expect(await opened(orderId)).toMatchObject({
      number: null,
      version: 1,
      productionPlace: { id: wired.placeId, code: 'LINE-1' },
      recipeVersion: { recipeId, recipeVersionId, versionNumber: 1 },
      materialRequest: null,
      lines: [
        {
          lineId: null,
          lineNo: 1,
          packedOutputNo: null,
          item: { code: 'BINDER' },
          stage: 'Grind',
          exact: kilograms('600'),
          rounded: kilograms('600'),
          lowerLimit: kilograms('594'),
          upperLimit: kilograms('606'),
          dispensed: kilograms('0'),
          finished: null,
        },
        { lineNo: 2, item: { code: 'FILLER' }, exact: kilograms('400') },
      ],
      residue: { quantity: kilograms('0'), lineNo: 2 },
      outputs: [
        { outputNo: 1, role: 'main', expected: kilograms('985'), reported: kilograms('0') },
      ],
      packingUse: [],
      postings: [],
      history: [{ from: null, to: 'draft', reason: 'saved' }],
    });
  });

  it('#1515 TC6 previews what the release then copies, for packed items too', async () => {
    const orderId = await releasePackedOrder(wired);
    const { recipeVersion, lines, outputs, residue } = await opened(orderId);
    const draft = await saveDraft(wired, {
      recipeVersionId: recipeVersion.recipeVersionId,
      packedOutputs: [{ itemId: items.packed.id, quantity: pieces('800') }],
    });
    const preview = await opened(draft.orderId);
    expect(preview.lines).toEqual(lines.map((line) => ({ ...line, lineId: null })));
    expect(preview.lines.map(({ packedOutputNo }) => packedOutputNo)).toContain(2);
    expect(preview.outputs).toEqual(outputs);
    expect(preview.residue).toEqual(residue);
  });

  it('#1515 opens also when a packed item has no recipe', async () => {
    const { recipeVersionId } = await publish();
    const packedOutputs = [{ itemId: items.packed.id, quantity: pieces('800') }];
    const { orderId } = await saveDraft(wired, { recipeVersionId, packedOutputs });
    const { lines, outputs } = await opened(orderId);
    expect(lines).toHaveLength(2);
    expect(outputs).toMatchObject([
      { role: 'main' },
      { role: 'packed', expected: pieces('800'), reported: pieces('0') },
    ]);
  });

  it('#1515 opens also when its recipe version was retired', async () => {
    const { recipeVersionId } = await publish();
    const { orderId } = await saveDraft(wired, { recipeVersionId });
    await recipes(wired.ports).retireVersion(requestBy(colleague()), {
      commandId: uuidv7(),
      recipeVersionId,
      expectedVersion: 2,
    });
    expect((await opened(orderId)).lines).toHaveLength(2);
  });

  it('#1515 shows the rounding difference and no lines when it fits none', async () => {
    const { recipeVersionId } = await publish();
    const { orderId } = await saveDraft(wired, {
      recipeVersionId,
      quantity: kilograms('10.0001'),
      packedOutputs: [{ itemId: items.packed.id, quantity: pieces('8') }],
    });
    expect(await opened(orderId)).toMatchObject({
      lines: [],
      residue: { quantity: kilograms('0.0001'), lineNo: 2 },
      outputs: [{ role: 'packed' }],
    });
  });

  it('#1515 opens after it was cancelled, with the reason', async () => {
    const { recipeVersionId } = await publish();
    const draft = await saveDraft(wired, { recipeVersionId });
    await orders(wired.ports).cancel(planner(), { ...draft, reasonCode: 'entered_in_error' });
    const { status, history } = await opened(draft.orderId);
    expect(status).toBe('cancelled');
    expect(history.at(-1)).toMatchObject({ to: 'cancelled', reasonCode: 'entered_in_error' });
  });
});

describe('a released order', () => {
  it('#1515 TC2 shows the exact and the rounded quantities and the residue', async () => {
    const { tolerance } = byQuantity.lines[0];
    const halves = {
      ...byPercentage,
      lines: [
        { itemId: items.binder.id, percentage: '50', tolerance },
        { itemId: items.filler.id, percentage: '50', tolerance, balance: true },
      ],
    };
    const { recipeVersionId } = await publish(halves);
    const draft = await saveDraft(wired, { recipeVersionId, quantity: kilograms('1.001') });
    await orders(wired.ports).release(planner(), draft);
    const { lines, residue, materialRequest } = await opened(draft.orderId);
    const stored = await storedLines();
    expect(lines.map(({ lineId }) => lineId)).toEqual(stored.map(({ id }) => id));
    expect(lines).toMatchObject([
      { exact: kilograms('0.5005'), rounded: kilograms('0.501') },
      { exact: kilograms('0.5005'), rounded: kilograms('0.5') },
    ]);
    expect(residue).toEqual({ quantity: kilograms('-0.001'), lineNo: 2 });
    expect(materialRequest).toEqual({ id: expect.any(String), number: 'MR-00001' });
  });

  it('#1515 TC3 shows what was dispensed against the limits, with an accepted deviation', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    const accept = (value: string, reason: string) =>
      floor(wired.ports).acceptDeviation(requestBy(colleague(), allKeys), {
        commandId: uuidv7(),
        orderLineId: binderLine.id,
        limit: { side: 'upper', quantity: kilograms(value) },
        reason,
      });
    await accept('607', 'First');
    await accept('610', 'Weak lot');
    await floor(wired.ports).dispense(supervisor(), take('608.5'));
    const finish = { commandId: uuidv7(), orderLineId: binderLine.id };
    await floor(wired.ports).finishLine(supervisor(), finish);
    const by = { id: colleague().id, name: colleague().email };
    expect((await opened(orderId)).lines[0]).toMatchObject({
      lineId: binderLine.id,
      lowerLimit: kilograms('594'),
      upperLimit: kilograms('610'),
      deviations: [{ side: 'upper', reason: 'Weak lot', by, at: expect.any(String) }],
      dispensed: kilograms('608.5'),
      finished: { by: { id: author().id, name: author().email }, at: expect.any(String) },
    });
  });

  it('#1515 TC4 shows output, yield and loss live, and the stored figures once it is closed', async () => {
    await trackByLot(items.packed.id);
    const orderId = await releasePackedOrder(wired);
    await report(orderId, made());
    const [bulk] = await stockAt(wired.storeId);
    await putDown(items.label.id, wired.placeId, { value: '900', unit: 'H87' });
    await report(orderId, {
      kind: 'packed',
      itemId: items.packed.id,
      bulk: { stockKeyId: bulk?.stockKeyId, quantity: kilograms('402') },
      materials: [],
      pieces: [{ toLocationId: wired.storeId, quantity: pieces('800') }],
    });
    const expected = {
      outputs: [
        {
          role: 'main',
          expected: kilograms('985'),
          reported: kilograms('500'),
          yield: { value: '50.761421', unit: 'P1' },
        },
        { role: 'packed', reported: pieces('800'), yield: { value: '100.000000', unit: 'P1' } },
      ],
      packingUse: [
        {
          kind: 'compared',
          bulkLot: { code: 'LOT_A' },
          expected: kilograms('400.000'),
          consumed: kilograms('402'),
          loss: kilograms('2'),
        },
      ],
    };
    expect(await opened(orderId)).toMatchObject(expected);
    await finishLines(wired, orderId);
    await orders(wired.ports).complete(planner(), nextStep(orderId, 3));
    expect(await opened(orderId)).toMatchObject({ status: 'completed', ...expected });
    await orders(wired.ports).close(planner(), nextStep(orderId, 4));
    const neverRead: ProductionPorts = {
      ...wired.ports,
      readDocumentMovements: async () => {
        throw new Error('the figures of a closed order are stored');
      },
    };
    expect(await opened(orderId, neverRead)).toMatchObject(expected);
  });

  it('#1515 TC5 shows who changed the status, when and why', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const { data: dispensed } = await floor(wired.ports).dispense(supervisor(), take('10'));
    const [movementId] = dispensed.movementIds;
    await floor(wired.ports).reversePosting(supervisor(), {
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId,
      movementId,
      reasonCode: 'wrong_stock',
    });
    const who = { by: { id: author().id, name: author().email }, at: expect.any(String) };
    const none = { reasonCode: null, movementId: null };
    expect((await opened(orderId)).history).toEqual([
      { ...who, ...none, from: null, to: 'draft', reason: 'saved' },
      { ...who, ...none, from: 'draft', to: 'released', reason: 'released' },
      {
        ...who,
        from: 'released',
        to: 'in_progress',
        reason: 'first_dispensing',
        reasonCode: null,
        movementId,
      },
      {
        ...who,
        from: 'in_progress',
        to: 'in_progress',
        reason: 'posting_reversed',
        reasonCode: 'wrong_stock',
        movementId,
      },
    ]);
  });

  it('#1515 lists what was posted for it, and which movement undid another', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const { data: dispensed } = await floor(wired.ports).dispense(supervisor(), take('10'));
    const [movementId] = dispensed.movementIds;
    const { data: reversed } = await floor(wired.ports).reversePosting(supervisor(), {
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId,
      movementId,
      reasonCode: 'wrong_stock',
    });
    const [reversalId] = reversed.movementIds;
    const line = {
      item: { code: 'BINDER' },
      baseQuantity: kilograms('10'),
      lot: { code: 'LOT-1' },
      handlingUnit: null,
    };
    expect((await opened(orderId)).postings).toMatchObject([
      { movementId, movementType: 'production', reversalOf: null, reversedBy: reversalId },
      { movementId: reversalId, reversalOf: movementId, reversedBy: null, lines: [line] },
    ]);
  });

  it('#1515 TC7 takes as many statements for an order with many dispensings as with one', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const statementsForDetail = async () => {
      counting.reset();
      await opened(orderId, wired.ports, counting.db);
      return counting.statements();
    };
    await floor(wired.ports).dispense(supervisor(), take('1'));
    const forOne = await statementsForDetail();
    for (let more = 0; more < 4; more += 1) {
      await floor(wired.ports).dispense(supervisor(), take('1'));
    }
    expect(await statementsForDetail()).toBe(forOne);
  });

  it('#1515 refuses a malformed order id and an unknown order', async () => {
    const detailOf = (orderId: string) =>
      refusalOf(orders(wired.ports).detail(planner(), { orderId }));
    expect(await detailOf('one')).toMatchObject({ code: 'WRITE-001' });
    expect(await detailOf(uuidv7())).toMatchObject({ code: 'order_not_found' });
  });
});
