import 'reflect-metadata';
import { PermissionCatalogue } from '@loomtiq/auth';
import { qualityTrendSchema, supplierQualitySchema } from '@loomtiq/contracts';
import { orgScopeResolver } from '@loomtiq/org';
import { useTestDatabase } from '@loomtiq/testing';
import { demoReceivedRollOrder } from '../demo/seed-roll-data';
import { registeredPermissions } from '../permissions';
import { supplierPeriodProjector } from '../system/supplier-period-providers';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { FOURTEEN_POINTS, rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;
const ROLL_COUNT = 3;

const catalogue = new PermissionCatalogue();
catalogue.register(registeredPermissions);

describe('the supplier quality figures through the host', () => {
  const host = useInspectionHost(database);
  const { rollRequest, inspectLot, inspectorWrite } = rollInspectionSteps(host);

  const read = (shift: InspectionShift, path: string) =>
    host.step(shift, { method: 'GET', path, bearer: shift.inspector });

  const readFigures = async (shift: InspectionShift) =>
    supplierQualitySchema.parse(await read(shift, '/v1/quality/supplier-quality?months=1'));

  /** The next pass of the job, for this tenant. */
  const projectNew = (shift: InspectionShift) =>
    supplierPeriodProjector({
      db: database.app,
      catalogue,
      resolver: orgScopeResolver(database.app),
    })(shift.seeded.tenantId, new AbortController().signal);

  it('#1805 TC1 projects new events: a rejected lot reaches the figures of its supplier', async () => {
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

    const { suppliers, headlineMeasure } = await readFigures(shift);
    expect(headlineMeasure).toMatchObject({ code: 'average_points_per_area', decimals: 1 });
    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]?.figures.current).toEqual({
      lots: { inspected: 1, rejected: 1 },
      firstPass: { passed: 0, decided: 1 },
      headline: { average: '8.900000', scoredLots: 1 },
    });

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
});
