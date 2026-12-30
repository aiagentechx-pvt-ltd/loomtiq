import 'reflect-metadata';
import { eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { PermissionCatalogue } from '@loomtiq/auth';
import { qualityTrendSchema, supplierQualitySchema } from '@loomtiq/contracts';
import { withTenantTransaction } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { useTestDatabase } from '@loomtiq/testing';
import { demoReceivedRollOrder } from '../demo/seed-roll-data';
import { registeredPermissions } from '../permissions';
import { rebuildSupplierFiguresCommand } from '../system/rebuild-supplier-figures';
import {
  SUPPLIER_PERIOD_ACTOR_ID,
  supplierPeriodProjector,
} from '../system/supplier-period-providers';
import { runTenantCommand, type TenantCommandDeps } from '../system/tenant-command';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { FOURTEEN_POINTS, rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;
const ROLL_COUNT = 3;

/** Reads who acted from the audit without the audit module, whose tables this app does not own. */
const auditActorProbe = pgSchema('audit').table('audit_entry', {
  entity: text('entity'),
  actorType: text('actor_type'),
  actorId: uuid('actor_id'),
  actorLabel: text('actor_label'),
});

const catalogue = new PermissionCatalogue();
catalogue.register(registeredPermissions);

describe('the supplier quality figures through the host', () => {
  const host = useInspectionHost(database);
  const { rollRequest, inspectLot, inspectorWrite } = rollInspectionSteps(host);

  const read = (shift: InspectionShift, path: string) =>
    host.step(shift, { method: 'GET', path, bearer: shift.inspector });

  const readFigures = async (shift: InspectionShift) =>
    supplierQualitySchema.parse(await read(shift, '/v1/quality/supplier-quality?months=1'));

  const systemEnv = () => ({
    db: database.app,
    catalogue,
    resolver: orgScopeResolver(database.app),
  });

  /** The next pass of the job, for this tenant. */
  const projectNew = (shift: InspectionShift) =>
    supplierPeriodProjector(systemEnv())(shift.seeded.tenantId, new AbortController().signal);

  /** Starts the rebuild command as an operator does, without a terminal. */
  async function startRebuild({ seeded: { tenantId } }: InspectionShift, options: string[]) {
    const printed: string[] = [];
    const deps: TenantCommandDeps = {
      io: {
        isTTY: false,
        log: (line) => void printed.push(line),
        ask: () => Promise.reject(new Error('there is no terminal')),
      },
      withDatabase: (_url, run) => run(systemEnv()),
      allTenants: () => Promise.resolve([tenantId]),
    };
    const outcome = await runTenantCommand(
      rebuildSupplierFiguresCommand,
      {
        argv: ['--tenant', tenantId, ...options],
        env: { DATABASE_URL: 'postgresql://app:secret@db.example:5432/loomtiq' },
      },
      deps,
    ).catch((error: unknown) => error);
    return { outcome, printed: printed.join('\n') };
  }

  /** Who the audit names for the changes of the figures. */
  const projectionActors = ({ seeded: { tenantId } }: InspectionShift) =>
    withTenantTransaction(
      database.app,
      { tenantId, userId: SUPPLIER_PERIOD_ACTOR_ID, branchIds: [], companyIds: [] },
      (tx) =>
        tx
          .selectDistinct({
            type: auditActorProbe.actorType,
            id: auditActorProbe.actorId,
            label: auditActorProbe.actorLabel,
          })
          .from(auditActorProbe)
          .where(eq(auditActorProbe.entity, 'supplier_period_stat')),
    );

  it('#1805 TC1 #1802 TC1 projects new events: a rejected lot reaches the figures and the score of its supplier', async () => {
    const shift = await host.startShift();
    expect((await readFigures(shift)).suppliers).toEqual([]);

    const held = await rollRequest(shift, SEEDED_FABRIC);
    const run = await inspectLot(
      shift,
      held,
      Array.from({ length: ROLL_COUNT }, () => FOURTEEN_POINTS),
    );
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/disposition`, {
      requestId: held.requestId,
      expectedRequestVersion: run.requestVersion,
      action: 'reject',
      reason: 'The shade is wrong',
    });
    await projectNew(shift);

    expect(await projectionActors(shift)).toEqual([
      { type: 'system', id: SUPPLIER_PERIOD_ACTOR_ID, label: 'system: supplier figures' },
    ]);
    const { suppliers, headlineMeasure } = await readFigures(shift);
    expect(headlineMeasure).toMatchObject({ code: 'average_points_per_area', decimals: 1 });
    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]?.figures.current).toEqual({
      lots: { inspected: 1, rejected: 1 },
      firstPass: { passed: 0, decided: 1 },
      headline: { average: '8.900000', scoredLots: 1 },
    });
    // 11.1 of the 20 points between worst and best, of the weight 30.
    expect(suppliers[0]).toMatchObject({ score: { value: '17', grade: 'D' }, trend: null });

    const trend = qualityTrendSchema.parse(await read(shift, '/v1/quality/quality-trend'));
    expect(trend.weeks.at(-1)?.average).toBe('8.900000');
    expect(trend.limit).toBe('20.000000');
    expect(trend.defects).toMatchObject({
      total: ROLL_COUNT * FOURTEEN_POINTS.length,
      largest: [
        { code: 'hole', defects: 9 },
        { code: 'slub', defects: 3 },
      ],
    });
  });

  /** Judges and releases one lot. Its result and its decision are the tenant's two events. */
  async function releaseLot(shift: InspectionShift) {
    const held = await rollRequest(shift, SEEDED_FABRIC);
    const run = await inspectLot(
      shift,
      held,
      Array.from({ length: ROLL_COUNT }, () => FOURTEEN_POINTS),
    );
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/disposition`, {
      requestId: held.requestId,
      expectedRequestVersion: run.requestVersion,
      action: 'release',
    });
  }

  it('#2477 TC2 the command makes the figures of a tenant again, as the system actor', async () => {
    const shift = await host.startShift();
    await releaseLot(shift);
    await projectNew(shift);

    const { outcome, printed } = await startRebuild(shift, ['--yes']);

    expect(outcome).toEqual([2]);
    expect(printed).toContain(
      `${shift.seeded.tenantId}: made again, 2 events added by this command`,
    );
    expect((await readFigures(shift)).suppliers[0]?.figures.current.lots).toEqual({
      inspected: 1,
      rejected: 0,
    });
    expect(await projectionActors(shift)).toEqual([
      { type: 'system', id: SUPPLIER_PERIOD_ACTOR_ID, label: 'system: supplier figures' },
    ]);
  });

  it('#2477 TC3 the command changes nothing until it is confirmed', async () => {
    const shift = await host.startShift();
    await releaseLot(shift);

    const { outcome, printed } = await startRebuild(shift, []);

    expect(String(outcome)).toContain('no terminal to confirm on');
    expect(printed).toContain('host db.example:5432, database loomtiq, user app:****');
    expect((await readFigures(shift)).suppliers).toEqual([]);
    expect(await projectionActors(shift)).toEqual([]);
  });
});
