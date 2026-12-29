import 'reflect-metadata';
import { inspectionRunSchema } from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { demoSampledRollOrder } from '../demo/seed-roll-data';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const [{ itemCode: SAMPLED_FABRIC }] = demoSampledRollOrder.lines;
/** Sixteen holes of 4 points fail a 91 m roll. */
const OVER_THE_LIMIT = Array.from({ length: 16 }, () => 'hole' as const);

describe('#2277 the sampled inspection of a freshly seeded demo', () => {
  const host = useInspectionHost(database);
  const { rollRequest, inspectRoll } = rollInspectionSteps(host);

  async function readSampledRun(shift: InspectionShift, requestId: string) {
    const run = await host.step(shift, {
      method: 'GET',
      path: `/v1/quality/requests/${requestId}/inspection`,
      bearer: shift.inspector,
    });
    return inspectionRunSchema.parse(run);
  }

  it('#2277 TC2 is in progress with 3 of its 10 rolls in the sample', async () => {
    const shift = await host.startShift();

    const request = await rollRequest(shift, SAMPLED_FABRIC);

    expect(request).toMatchObject({ state: 'in_progress', place: { code: 'INS-01' } });
    const { sample, units } = await readSampledRun(shift, request.requestId);
    expect(units).toHaveLength(10);
    expect(sample).toMatchObject({ lotSize: 10, targetSize: 3, unitsInSample: 3, raised: false });
  });

  it('#2277 TC3 takes two more rolls when the first roll fails', async () => {
    const shift = await host.startShift();
    const { requestId } = await rollRequest(shift, SAMPLED_FABRIC);
    const started = await readSampledRun(shift, requestId);
    const sampledRoll = started.units.find(({ sampleOrigin }) => sampleOrigin === 'plan');
    if (!sampledRoll) {
      throw new Error('The seeded inspection has no roll in its sample.');
    }

    await inspectRoll(shift, sampledRoll.inspectionUnitId, OVER_THE_LIMIT);

    const { sample } = await readSampledRun(shift, requestId);
    expect(sample).toMatchObject({ unitsInSample: 5, unitsFinished: 1, raised: true });
  });
});
