import {
  capturePaths,
  type dispositionActions,
  inspectionPaths,
  productionFloorPaths,
  qualityCommandPaths,
  qualityReadPaths,
  type DispenseResult,
  type InspectionRun,
  type ReportOutputResult,
  type WorklistRow,
} from '@loomtiq/contracts';
import { BULK_ITEM } from '../demo/seed-paints-data';
import { dispenseBody, itemIdOf, kilograms, placeIdOf, type Plant } from './paints-host-support';

const STANDARD_CODE = 'decorative_batch';
/** A result inside the limits of the pack for each thing the standard measures. */
const RESULTS_THAT_PASS = {
  viscosity: { value: '1000', unit: 'C24' },
  density: { value: '1.25', unit: 'B35' },
  colour_difference: { value: '0.5', unit: 'C62' },
  gloss: { value: '85', unit: 'C62' },
  fineness_of_grind: { value: '20', unit: '4H' },
  solids: { value: '56', unit: 'P1' },
  voc: { value: '20', unit: 'GL' },
};
/** Far below the 900 mPa·s the standard asks for. */
export const TOO_THIN = { ...RESULTS_THAT_PASS, viscosity: { value: '700', unit: 'C24' } };

const today = ({ seeded }: Plant) => ({ businessDate: seeded.businessDate });

/** The operator takes a material from the store for its line of the order. */
export async function dispense(
  plant: Plant,
  taking: Parameters<typeof dispenseBody>[1],
): Promise<DispenseResult> {
  const body = await dispenseBody(plant, taking);
  return plant.as('OPR-1').post(productionFloorPaths.dispense, body);
}

/** The operator reports bulk of one batch lot into the tanks on hold. */
export const reportBulk = (
  plant: Plant,
  { orderId, lotCode, kilos }: { orderId: string; lotCode: string; kilos: string },
): Promise<ReportOutputResult> =>
  plant.as('OPR-1').post(productionFloorPaths.reportOutput, {
    ...today(plant),
    orderId,
    lines: [
      {
        kind: 'made',
        itemId: itemIdOf(plant, BULK_ITEM),
        toLocationId: placeIdOf(plant, 'QUA-01'),
        quantity: kilograms(kilos),
        lotCode,
      },
    ],
  });

const requestPath = (path: string, requestId: string) => path.replace('{requestId}', requestId);

export const readRequest = (plant: Plant, requestId: string) =>
  plant.as('INSP-1').get<WorklistRow>(requestPath(qualityReadPaths.request, requestId));

export const readRun = (plant: Plant, requestId: string) =>
  plant.as('INSP-1').get<InspectionRun>(requestPath(capturePaths.run, requestId));

/** The inspector measures the one sample of the batch and finishes the inspection. */
export async function inspectBatch(
  plant: Plant,
  requestId: string,
  results = RESULTS_THAT_PASS,
): Promise<InspectionRun> {
  const inspector = plant.as('INSP-1');
  await inspector.post(requestPath(inspectionPaths.start, requestId), {
    ...today(plant),
    requestId,
    expectedRequestVersion: (await readRequest(plant, requestId)).version,
    standardCode: STANDARD_CODE,
  });
  const { units, requestVersion } = await readRun(plant, requestId);
  for (const { inspectionUnitId } of units) {
    const unit = { ...today(plant), inspectionUnitId };
    const pathOf = (path: string) => path.replace('{inspectionUnitId}', inspectionUnitId);
    for (const [characteristicCode, value] of Object.entries(results)) {
      await inspector.post(pathOf(capturePaths.result), { ...unit, characteristicCode, value });
    }
    await inspector.post(pathOf(capturePaths.finishUnit), unit);
  }
  await inspector.post(requestPath(capturePaths.finishInspection, requestId), {
    ...today(plant),
    requestId,
    expectedRequestVersion: requestVersion,
  });
  return readRun(plant, requestId);
}

/** The inspector decides what happens to the inspected batch. */
export async function decide(
  plant: Plant,
  requestId: string,
  action: (typeof dispositionActions)[number],
): Promise<void> {
  await plant.as('INSP-1').post(requestPath(qualityCommandPaths.disposition, requestId), {
    requestId,
    expectedRequestVersion: (await readRequest(plant, requestId)).version,
    action,
  });
}
