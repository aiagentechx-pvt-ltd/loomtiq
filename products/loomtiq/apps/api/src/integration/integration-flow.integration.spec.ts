import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { boolean, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import {
  BRANCH_HEADER,
  connectionResultSchema,
  deliveriesSchema,
  movementResultSchema,
  outboundRecordSchema,
  stockCheckSchema,
  stockPageSchema,
  type OutboundRecordKind,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import type { IntegrationHttpPorts } from '@loomtiq/integration';
import { orgScopeResolver } from '@loomtiq/org';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import { freshCatalogue } from '../demo/seed-context';
import { demoFinishedGoods } from '../demo/seed-data';
import { goodsReceiptsFor, integrationPorts } from '../modules/integration-ports';
import { buildModulePorts } from '../modules/ports';
import { ConnectionPass, type ConnectionJob } from '../system/connection-pass';
import {
  dailyStockCheck,
  integrationDispatch,
  INTEGRATION_DISPATCH_ACTOR_ID,
  STOCK_CHECK_ACTOR_ID,
} from '../system/integration-jobs';
import { OUTBOX_PRUNER_ACTOR_ID, outboxTenantPruner } from '../system/outbox-prune-providers';
import {
  confirmedFabricReceipt,
  draftFabricReceipt,
  locationIdOf,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();
const fileRoot = mkdtempSync(join(tmpdir(), 'integration-files-'));
const FOLDER = 'outbound';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Read-only probe of who the audit names. */
const auditActorProbe = pgSchema('audit').table('audit_entry', {
  actorId: uuid('actor_id').notNull(),
  actorType: text('actor_type').notNull(),
  actorLabel: text('actor_label').notNull(),
});

/** Read-only probe of the outbox events that are left. */
const outboxProbe = pgSchema('inventory').table('outbox_event', {
  movementId: uuid('movement_id').notNull(),
});

/** Switches a branch off, as its screen does. */
const branchProbe = pgSchema('org').table('branch', {
  id: uuid('id').notNull(),
  active: boolean('active').notNull(),
});

describe('#501 the file exchange through the host', () => {
  const host = useInspectionHost(database, { integrationFileRoot: fileRoot });

  beforeEach(async () => {
    await rm(fileRoot, { recursive: true, force: true });
    await mkdir(fileRoot);
  });

  afterAll(async () => {
    await rm(fileRoot, { recursive: true });
  });

  const catalogue = freshCatalogue();
  let ports: { integration: IntegrationHttpPorts; purchasing: PurchasingPorts };

  beforeAll(() => {
    const resolver = orgScopeResolver(database.app);
    const { inventory, purchasing } = buildModulePorts({ db: database.app, resolver });
    ports = { integration: integrationPorts({ inventory, fileRoot }), purchasing };
  });

  /** One pass of a worker's job, as the host's worker runs it. */
  function runOnce(shift: InspectionShift, job: ConnectionJob): Promise<void> {
    const env = { db: database.app, catalogue, resolver: orgScopeResolver(database.app) };
    return new ConnectionPass(env, () => Promise.resolve([shift.seeded.tenantId]), job).runOnce();
  }

  const dispatch = (shift: InspectionShift) =>
    runOnce(shift, integrationDispatch(catalogue, ports));

  const post = <T>(shift: InspectionShift, path: string, body: object = {}) =>
    host.step<T>(shift, {
      method: 'POST',
      path,
      bearer: shift.owner,
      body: { commandId: uuidv7(), ...body },
    });

  /** Connects the branch to a folder, maps the units and switches one flow on. */
  async function connectBranch(
    shift: InspectionShift,
    { flowKey, units }: { flowKey: OutboundRecordKind; units: readonly string[] },
  ): Promise<string> {
    const { connectionId } = connectionResultSchema.parse(
      await post(shift, '/v1/integration/connections', {
        name: 'Connection A',
        adapterKey: 'file',
        settings: { folder: FOLDER, format: 'json' },
        sandbox: false,
      }),
    );
    const connectionPath = `/v1/integration/connections/${connectionId}`;
    await post(shift, `${connectionPath}/unit-mappings`, {
      connectionId,
      basedOnVersion: 0,
      rows: units.map((unit) => ({ unit, externalUnitCode: `EXT-${unit}`, decimals: 6 })),
    });
    await post(shift, `${connectionPath}/test`);
    await post(shift, `${connectionPath}/flows/${flowKey}`, { connectionId, flowKey, state: 'on' });
    return connectionId;
  }

  async function looseFinishedStock(shift: InspectionShift): Promise<StockLine> {
    const locationId = locationIdOf(shift, demoFinishedGoods.locationCode);
    const page = await host.step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?locationId=${locationId}&pageSize=50`,
      bearer: shift.owner,
    });
    const line = stockPageSchema.parse(page).rows.find((row) => row.handlingUnit === null);
    if (!line) {
      throw new Error('The seed left no loose finished stock.');
    }
    return line;
  }

  /** Returns the id of the movement. */
  async function transferOne(shift: InspectionShift, line: StockLine): Promise<string> {
    const posted = await post(shift, '/v1/inventory/movements/transfer', {
      businessDate: shift.seeded.businessDate,
      lines: [
        {
          stockKeyId: line.stockKeyId,
          quantity: { value: '1', unit: line.onHand.unit },
          toLocationId: locationIdOf(shift, 'FG-02'),
        },
      ],
    });
    return movementResultSchema.parse(posted).movementId;
  }

  /** The records in the files of the tenant's folder. */
  async function sentRecords(shift: InspectionShift) {
    const folder = join(fileRoot, shift.seeded.tenantId, FOLDER);
    const names = (await readdir(folder)).filter((name) => name.endsWith('.json'));
    return Promise.all(
      names.map(async (name) => {
        const sent: { record: unknown } = JSON.parse(await readFile(join(folder, name), 'utf8'));
        return outboundRecordSchema.parse(sent.record);
      }),
    );
  }

  async function deliveriesOf(shift: InspectionShift, status: string) {
    const page = await host.step(shift, {
      method: 'GET',
      path: `/v1/integration/deliveries?status=${status}&pageSize=50`,
      bearer: shift.owner,
    });
    return deliveriesSchema.parse(page).rows;
  }

  /** Who the audit names for this actor id. */
  const auditActorsOf = (shift: InspectionShift, actorId: string) =>
    withTenantTransaction(
      database.app,
      { tenantId: shift.seeded.tenantId, userId: actorId, branchIds: [], companyIds: [] },
      (tx) =>
        tx
          .selectDistinct({ type: auditActorProbe.actorType, label: auditActorProbe.actorLabel })
          .from(auditActorProbe)
          .where(eq(auditActorProbe.actorId, actorId)),
    );

  it('#501 TC2 #501 TC3 writes a posted transfer to one file, however often the worker runs', async () => {
    const shift = await host.startShift();
    const line = await looseFinishedStock(shift);
    await connectBranch(shift, { flowKey: 'transfer', units: [line.onHand.unit] });
    await transferOne(shift, line);

    await dispatch(shift);
    await dispatch(shift);

    expect(await sentRecords(shift)).toMatchObject([
      {
        kind: 'transfer',
        lines: [
          {
            item: { code: demoFinishedGoods.itemCode },
            fromLocation: { code: demoFinishedGoods.locationCode },
            toLocation: { code: 'FG-02' },
          },
        ],
      },
    ]);
    expect(await deliveriesOf(shift, 'delivered')).toHaveLength(1);
    expect(await auditActorsOf(shift, INTEGRATION_DISPATCH_ACTOR_ID)).toEqual([
      { type: 'system', label: 'system: integration dispatch' },
    ]);
  });

  it('#501 TC2 writes a confirmed goods receipt with its supplier and purchase orders', async () => {
    const shift = await host.startShift();
    await connectBranch(shift, { flowKey: 'goods_receipt', units: ['MTR', 'H87'] });
    const goodsReceiptId = await confirmedFabricReceipt(host, shift, 'The seed made no delivery.');

    await dispatch(shift);

    const orderedLine = { purchaseOrder: { lineId: expect.any(String) } };
    expect(await deliveriesOf(shift, 'error')).toEqual([]);
    expect(await sentRecords(shift)).toMatchObject([
      {
        kind: 'goods_receipt',
        goodsReceipt: { id: goodsReceiptId },
        supplier: { code: 'SUP-BG-01' },
        lines: [orderedLine, orderedLine, orderedLine],
      },
    ]);
  });

  it('#501 TC2 writes an adjustment as a loss, because the adjustment location is virtual', async () => {
    const shift = await host.startShift();
    const line = await looseFinishedStock(shift);
    await connectBranch(shift, { flowKey: 'adjustment', units: [line.onHand.unit] });
    await post(shift, '/v1/inventory/movements/adjustment', {
      businessDate: shift.seeded.businessDate,
      reasonCode: 'correction',
      lines: [{ stockKeyId: line.stockKeyId, quantity: { value: '-1', unit: line.onHand.unit } }],
    });

    await dispatch(shift);

    expect(await deliveriesOf(shift, 'error')).toEqual([]);
    expect(await sentRecords(shift)).toMatchObject([
      { kind: 'adjustment', lines: [{ direction: 'loss' }] },
    ]);
  });

  it('#501 TC1 leaves out a goods receipt that is a draft or unknown', async () => {
    const shift = await host.startShift();
    const draft = await draftFabricReceipt(host, shift, 'The seed made no delivery.');
    const resolver = orgScopeResolver(database.app);
    const auth = {
      tenantId: shift.seeded.tenantId,
      userId: INTEGRATION_DISPATCH_ACTOR_ID,
      assignment: { level: 'corporate' as const },
    };
    const goodsReceipts = goodsReceiptsFor(ports.purchasing, { auth, resolver });

    const found = await withScopedTransaction(database.app, auth, resolver, (tx) =>
      goodsReceipts(tx, [draft.goodsReceiptId, uuidv7()]),
    );

    expect(found).toEqual(new Map());
  });

  it('#501 TC5 stores one check when two replicas find the same connection due', async () => {
    const shift = await host.startShift();
    const line = await looseFinishedStock(shift);
    const connectionId = await connectBranch(shift, {
      flowKey: 'transfer',
      units: [line.onHand.unit],
    });
    await uploadStockFile(shift, connectionId, line);
    const today = new Date();
    const job = dailyStockCheck(catalogue, ports.integration, () => today);
    const checks: unknown[] = [];

    await runOnce(shift, {
      ...job,
      connectionIds: () => Promise.resolve([connectionId, connectionId]),
      runConnection: async (caller, pass) => {
        checks.push(await job.runConnection(caller, pass));
      },
    });

    expect(checks).toHaveLength(2);
    expect(checks[1]).toEqual(checks[0]);
  });

  it('#501 TC5 checks the stock against the file once a day', async () => {
    const shift = await host.startShift();
    const line = await looseFinishedStock(shift);
    const connectionId = await connectBranch(shift, {
      flowKey: 'transfer',
      units: [line.onHand.unit],
    });
    await uploadStockFile(shift, connectionId, line);
    const checkStock = (now: Date) =>
      runOnce(
        shift,
        dailyStockCheck(catalogue, ports.integration, () => now),
      );
    const latestCheck = async () =>
      stockCheckSchema.parse(
        await host.step(shift, {
          method: 'GET',
          path: `/v1/integration/connections/${connectionId}/stock-checks/latest`,
          bearer: shift.owner,
        }),
      );

    await checkStock(new Date());
    const first = await latestCheck();
    expect(first.trigger).toBe('scheduled');
    expect(await auditActorsOf(shift, STOCK_CHECK_ACTOR_ID)).toEqual([
      { type: 'system', label: 'system: stock check' },
    ]);

    await checkStock(new Date());
    expect((await latestCheck()).checkId).toBe(first.checkId);

    await checkStock(new Date(Date.now() + DAY_MS));
    expect((await latestCheck()).checkId).not.toBe(first.checkId);
  });

  describe('#1337 when old outbox events are deleted', () => {
    const RETENTION_DAYS = 90;
    /** Past the ten minutes the next pass looks back, and well within the 15 the sign-in lasts. */
    const PAST_LOOK_BACK_MS = 12 * 60 * 1000;

    afterEach(() => {
      vi.useRealTimers();
    });

    /** The host posts with this clock. Only the date is set, so that nothing waits for a timer. */
    const setClock = (now: Date) => vi.useFakeTimers({ toFake: ['Date'], now });

    /** The pruning of the tenant, 100 days from now. */
    const pruneLater = ({ seeded }: InspectionShift) =>
      outboxTenantPruner(
        { db: database.app, catalogue, resolver: orgScopeResolver(database.app) },
        { retentionDays: RETENTION_DAYS, maxRowsPerTenant: 1_000 },
        () => new Date(Date.now() + 100 * DAY_MS),
      )(seeded.tenantId, new AbortController().signal);

    /** With the scope of the pruner: every branch of the tenant. */
    const asPruner = <T>({ seeded }: InspectionShift, work: (tx: AppDatabase) => Promise<T>) =>
      withScopedTransaction(
        database.app,
        {
          tenantId: seeded.tenantId,
          userId: OUTBOX_PRUNER_ACTOR_ID,
          assignment: { level: 'corporate' },
        },
        orgScopeResolver(database.app),
        work,
      );

    /** The movements of these that still have an event. */
    const withEvent = (shift: InspectionShift, movementIds: readonly string[]) =>
      asPruner(shift, async (tx) => {
        const left = (await tx.select().from(outboxProbe)).map(({ movementId }) => movementId);
        return movementIds.filter((movementId) => left.includes(movementId));
      });

    it('#1337 TC1 #1337 TC11 deletes what was sent, and the reversal of it is still sent, once', async () => {
      const shift = await host.startShift();
      const line = await looseFinishedStock(shift);
      await connectBranch(shift, { flowKey: 'transfer', units: [line.onHand.unit] });
      const first = await transferOne(shift, line);
      await dispatch(shift);
      setClock(new Date(Date.now() + PAST_LOOK_BACK_MS));
      const second = await transferOne(shift, line);
      await dispatch(shift);

      expect((await pruneLater(shift)).deleted).toBeGreaterThan(0);

      // The next pass looks back ten minutes, so it reads the second one again.
      expect(await withEvent(shift, [first, second])).toEqual([second]);
      expect(await auditActorsOf(shift, OUTBOX_PRUNER_ACTOR_ID)).toEqual([
        { type: 'system', label: 'system: outbox pruning' },
      ]);

      await post(shift, '/v1/inventory/movements/reversal', {
        businessDate: shift.seeded.businessDate,
        movementId: first,
        reasonCode: 'correction',
      });
      await dispatch(shift);

      const sent = await sentRecords(shift);
      expect(sent).toHaveLength(3);
      expect(sent.filter(({ reversalOf }) => reversalOf !== null)).toHaveLength(1);
      expect(await deliveriesOf(shift, 'delivered')).toHaveLength(3);
    });

    /** A dispatch while the items have no code, so no record can be built. */
    const dispatchWithoutCodes = (shift: InspectionShift) =>
      runOnce(
        shift,
        integrationDispatch(catalogue, {
          ...ports,
          integration: {
            ...ports.integration,
            masters: async (tx, wanted) => ({
              ...(await ports.integration.masters(tx, wanted)),
              items: new Map(),
            }),
          },
        }),
      );

    it('#1337 TC2 #1337 TC3 keeps the events of failed deliveries and unread ones, and all are sent later', async () => {
      const shift = await host.startShift();
      const line = await looseFinishedStock(shift);
      await connectBranch(shift, { flowKey: 'transfer', units: [line.onHand.unit] });
      const failedFirst = await transferOne(shift, line);
      await dispatchWithoutCodes(shift);
      setClock(new Date(Date.now() + PAST_LOOK_BACK_MS));
      const failedNext = await transferOne(shift, line);
      await dispatchWithoutCodes(shift);
      const unread = await transferOne(shift, line);
      const all = [failedFirst, failedNext, unread];

      await pruneLater(shift);

      expect(await withEvent(shift, all)).toEqual(all);
      const failed = await deliveriesOf(shift, 'error');
      expect(failed).toHaveLength(2);
      // They have no record yet, so sending them reads their events again.
      await post(shift, '/v1/integration/deliveries/retry', {
        deliveryIds: failed.map(({ deliveryId }) => deliveryId),
      });
      await dispatch(shift);
      expect(await sentRecords(shift)).toHaveLength(3);
      expect(await deliveriesOf(shift, 'delivered')).toHaveLength(3);
    });

    it('#1337 TC3 treats a branch that is switched off like any other', async () => {
      const shift = await host.startShift();
      const line = await looseFinishedStock(shift);
      await connectBranch(shift, { flowKey: 'transfer', units: [line.onHand.unit] });
      const sent = await transferOne(shift, line);
      await dispatch(shift);
      setClock(new Date(Date.now() + PAST_LOOK_BACK_MS));
      await transferOne(shift, line);
      await dispatch(shift);
      const unread = await transferOne(shift, line);
      await asPruner(shift, (tx) =>
        tx
          .update(branchProbe)
          .set({ active: false })
          .where(eq(branchProbe.id, shift.branchId))
          .returning({ id: branchProbe.id }),
      );

      await pruneLater(shift);

      expect(await withEvent(shift, [sent, unread])).toEqual([unread]);
    });

    it('#1337 TC5 deletes the events of a branch without a connection', async () => {
      const shift = await host.startShift();
      const movementId = await transferOne(shift, await looseFinishedStock(shift));

      expect(await pruneLater(shift)).toMatchObject({ kept: 0, stoppedAtLimit: false });

      expect(await withEvent(shift, [movementId])).toEqual([]);
    });

    it('#1337 TC1 deletes nothing that is younger than the days kept', async () => {
      const shift = await host.startShift();
      const movementId = await transferOne(shift, await looseFinishedStock(shift));
      const prune = outboxTenantPruner(
        { db: database.app, catalogue, resolver: orgScopeResolver(database.app) },
        { retentionDays: RETENTION_DAYS, maxRowsPerTenant: 1_000 },
      );

      expect(await prune(shift.seeded.tenantId, new AbortController().signal)).toEqual({
        deleted: 0,
        kept: 0,
        stoppedAtLimit: false,
      });
      expect(await withEvent(shift, [movementId])).toEqual([movementId]);
    });
  });

  async function uploadStockFile(
    shift: InspectionShift,
    connectionId: string,
    line: StockLine,
  ): Promise<void> {
    const form = new FormData();
    form.set('commandId', uuidv7());
    form.set('takenAt', new Date().toISOString());
    const rows = [
      'Item code,Location code,Quantity,Unit',
      `${demoFinishedGoods.itemCode},${demoFinishedGoods.locationCode},1,${line.onHand.unit}`,
    ];
    form.set('file', new Blob([rows.join('\n')], { type: 'text/csv' }), 'stock.csv');
    const answer = await fetch(
      `${host.baseUrl()}/v1/integration/connections/${connectionId}/stock-snapshots`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${shift.owner}`, [BRANCH_HEADER]: shift.branchId },
        body: form,
      },
    );
    expect(await answer.text()).toContain('snapshotId');
  }
});
