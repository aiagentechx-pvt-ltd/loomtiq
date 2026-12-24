import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import {
  BRANCH_HEADER,
  connectionResultSchema,
  deliveriesSchema,
  outboundRecordSchema,
  stockCheckSchema,
  stockPageSchema,
  type OutboundRecordKind,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7, withTenantTransaction } from '@loomtiq/db';
import type { IntegrationHttpPorts } from '@loomtiq/integration';
import { orgScopeResolver } from '@loomtiq/org';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import { useTestDatabase } from '@loomtiq/testing';
import { freshCatalogue } from '../demo/seed-context';
import { demoFinishedGoods } from '../demo/seed-data';
import { integrationPorts } from '../modules/integration-ports';
import { buildModulePorts } from '../modules/ports';
import { ConnectionPass, type ConnectionJob } from '../system/connection-pass';
import {
  dailyStockCheck,
  integrationDispatch,
  INTEGRATION_DISPATCH_ACTOR_ID,
} from '../system/integration-jobs';
import {
  confirmedFabricReceipt,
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

  async function transferOne(shift: InspectionShift, line: StockLine): Promise<void> {
    await post(shift, '/v1/inventory/movements/transfer', {
      businessDate: shift.seeded.businessDate,
      lines: [
        {
          stockKeyId: line.stockKeyId,
          quantity: { value: '1', unit: line.onHand.unit },
          toLocationId: locationIdOf(shift, 'FG-02'),
        },
      ],
    });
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
    const actors = await withTenantTransaction(
      database.app,
      { tenantId: shift.seeded.tenantId, userId: uuidv7(), branchIds: [], companyIds: [] },
      (tx) =>
        tx
          .select({ type: auditActorProbe.actorType, label: auditActorProbe.actorLabel })
          .from(auditActorProbe)
          .where(eq(auditActorProbe.actorId, INTEGRATION_DISPATCH_ACTOR_ID))
          .groupBy(auditActorProbe.actorType, auditActorProbe.actorLabel),
    );
    expect(actors).toEqual([{ type: 'system', label: 'system: integration dispatch' }]);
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

    await checkStock(new Date());
    expect((await latestCheck()).checkId).toBe(first.checkId);

    await checkStock(new Date(Date.now() + DAY_MS));
    expect((await latestCheck()).checkId).not.toBe(first.checkId);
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
