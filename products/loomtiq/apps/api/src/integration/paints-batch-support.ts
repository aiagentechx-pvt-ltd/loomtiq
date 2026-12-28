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
import { BULK_ITEM, FINISHED_ITEM } from '../demo/seed-paints-data';
import {
  dispenseBody,
  itemIdOf,
  kilograms,
  pieces,
  placeIdOf,
  readOrder,
  readStock,
  variantIdOf,
  type Plant,
} from './paints-host-support';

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

interface BulkReport {
  readonly orderId: string;
  readonly lotCode: string;
  readonly kilos: string;
  /** The day it was made: today when left out. */
  readonly businessDate?: string;
}

/** The operator reports bulk of one batch lot into the tanks on hold. */
export const reportBulk = (
  plant: Plant,
  { orderId, lotCode, kilos, businessDate = plant.seeded.businessDate }: BulkReport,
): Promise<ReportOutputResult> =>
  plant.as('OPR-1').post(productionFloorPaths.reportOutput, {
    businessDate,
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

/** Packs of one size, and the bulk that was drawn to fill them. */
interface Filling {
  readonly variantCode: string;
  readonly count: string;
  readonly kilos: string;
}

/** The operator takes the empty cans and labels of every pack from the store, each for its line. */
async function dispensePackages(plant: Plant, orderId: string): Promise<void> {
  const { lines, outputs } = await readOrder(plant, orderId);
  for (const { packedOutputNo, lineId, item } of lines) {
    const output = outputs.find(({ outputNo }) => outputNo === packedOutputNo);
    if (output === undefined || item.code === BULK_ITEM) {
      continue;
    }
    const [stock] = await readStock(plant, item.code);
    if (stock === undefined) {
      throw new Error(`There is no ${item.code} in stock.`);
    }
    await plant.as('OPR-1').post(productionFloorPaths.dispense, {
      ...today(plant),
      orderLineId: lineId,
      stockKeyId: stock.stockKeyId,
      quantity: output.expected,
    });
  }
}

/** For an order whose packs are filled, but whose batch materials were not dispensed yet: the operator takes all of each from the store and finishes every line. */
export async function dispenseAndFinishLines(plant: Plant, orderId: string): Promise<void> {
  const operator = plant.as('OPR-1');
  const { lines } = await readOrder(plant, orderId);
  for (const { packedOutputNo, item, rounded } of lines) {
    if (packedOutputNo === null && rounded !== null) {
      await dispense(plant, { orderId, itemCode: item.code, kilos: rounded.value });
    }
  }
  for (const { lineId: orderLineId } of lines) {
    await operator.post(productionFloorPaths.finishLine, { orderLineId });
  }
}

/** The operator fills packs from one released batch lot into the finished goods store. */
export async function fillPacks(
  plant: Plant,
  { orderId, lotCode, fillings }: { orderId: string; lotCode: string; fillings: Filling[] },
): Promise<ReportOutputResult> {
  await dispensePackages(plant, orderId);
  const bulk = (await readStock(plant, BULK_ITEM)).find(({ lot }) => lot?.code === lotCode);
  if (bulk === undefined) {
    throw new Error(`There is no bulk of lot ${lotCode} in stock.`);
  }
  return plant.as('OPR-1').post(productionFloorPaths.reportOutput, {
    ...today(plant),
    orderId,
    lines: fillings.map(({ variantCode, count, kilos }) => ({
      kind: 'packed',
      itemId: itemIdOf(plant, FINISHED_ITEM),
      variantId: variantIdOf(plant, variantCode),
      bulk: { stockKeyId: bulk.stockKeyId, quantity: kilograms(kilos) },
      materials: [],
      pieces: [{ toLocationId: placeIdOf(plant, 'FG-01'), quantity: pieces(count) }],
    })),
  });
}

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

/** The one inspection that a report of bulk opened. */
export function onlyRequestOf({ inspectionRequestIds }: ReportOutputResult): string {
  const [requestId, ...others] = inspectionRequestIds;
  if (requestId === undefined || others.length > 0) {
    throw new Error(`The report opened ${inspectionRequestIds.length} inspections, not one.`);
  }
  return requestId;
}

/** A batch that was made, passed its test and is released, so it can be filled. */
export async function makeReleasedBatch(
  plant: Plant,
  { orderId, lotCode, kilos }: { orderId: string; lotCode: string; kilos: string },
): Promise<void> {
  const requestId = onlyRequestOf(await reportBulk(plant, { orderId, lotCode, kilos }));
  await inspectBatch(plant, requestId);
  await decide(plant, requestId, 'release');
}
