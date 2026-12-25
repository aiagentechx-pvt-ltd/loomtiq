import { Logger } from '@nestjs/common';
import type { RecordAttributesCommand, StockAttribute } from '@loomtiq/contracts';
import {
  checkAttributeValues,
  readStockKeyTracking,
  recordAttributesCommand,
  type InventoryPorts,
  type StockKeyTracking,
  type TrackingDefinitions,
} from '@loomtiq/inventory';
import { convertQuantity, quantity, toStorageQuantity, type Quantity } from '@loomtiq/quantity';
import type { MeasuredSubject, QualityPorts } from '@loomtiq/quality';
import { deriveCommandId } from '@loomtiq/write';

const QUALITY_RESULT_REASON = 'quality_result';

const logger = new Logger('measured-attributes');

type Target = RecordAttributesCommand['target'];
type MeasuredValue = MeasuredSubject['values'][number];

interface PlacedValues {
  readonly target: Target;
  readonly attributes: StockAttribute[];
}

/** Where a stock key's values may go, the handling unit before the lot. */
function targetsOf({ handlingUnitId, lotId }: StockKeyTracking): Target[] {
  const targets: Target[] = [];
  if (handlingUnitId !== null) {
    targets.push({ kind: 'handling_unit', id: handlingUnitId });
  }
  if (lotId !== null) {
    targets.push({ kind: 'lot', id: lotId });
  }
  return targets;
}

/** The value in the attribute's unit, rounded once to that unit's decimals. Throws a `RangeError` when it does not fit. */
function valueIn(unitCode: string, { value, unit }: MeasuredValue): Quantity {
  // A unit without a fixed factor still states its own values, and `convertQuantity` refuses it.
  const converted =
    unit === unitCode
      ? quantity(value, unit)
      : convertQuantity({ value, unit }, unitCode, 'half-up');
  toStorageQuantity(converted);
  return converted;
}

/**
 * The measurement as inventory takes it. One that cannot be stated in the attribute's unit is left
 * out with a warning: a finished unit cannot be corrected, so refusing would block the decision for
 * good. The measurement itself stays in the inspection.
 */
function attributeOf(
  measured: MeasuredValue,
  definitions: TrackingDefinitions,
  stockKeyId: string,
): StockAttribute | null {
  const { attributeCode } = measured;
  const unitCode = definitions.attributes.find(({ code }) => code === attributeCode)?.unitCode;
  if (unitCode === undefined) {
    throw new Error(`Attribute ${attributeCode} is linked and has no unit in the pack.`);
  }
  try {
    return { code: attributeCode, ...valueIn(unitCode, measured), source: 'measured' };
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    logger.warn(
      `Attribute ${attributeCode} of stock key ${stockKeyId} was not written: ${error.message}`,
    );
    return null;
  }
}

/** Whether the attribute applies to the target; a handling unit's type can limit what it takes. */
function takes(
  target: Target,
  attribute: StockAttribute,
  {
    definitions,
    handlingUnitTypeKey,
  }: {
    definitions: TrackingDefinitions;
    handlingUnitTypeKey: string | null;
  },
): boolean {
  const problems = checkAttributeValues(definitions.attributes, {
    target: target.kind,
    values: [attribute],
    ...(handlingUnitTypeKey === null ? {} : { handlingUnitTypeKey }),
    handlingUnitTypes: definitions.handlingUnitTypes,
  });
  // Any other problem is a mistake here, which inventory refuses by name.
  return problems.every(({ problem }) => problem !== 'attribute_not_defined');
}

/** Each value goes to the first target that takes it. One that applies to neither is left out. */
export function placeValues(
  { stockKeyId, values }: MeasuredSubject,
  tracking: StockKeyTracking,
  definitions: TrackingDefinitions,
): PlacedValues[] {
  const { handlingUnitTypeKey } = tracking;
  const placed = targetsOf(tracking).map((target): PlacedValues => ({ target, attributes: [] }));
  for (const measured of values) {
    const attribute = attributeOf(measured, definitions, stockKeyId);
    if (attribute !== null) {
      placed
        .find(({ target }) => takes(target, attribute, { definitions, handlingUnitTypeKey }))
        ?.attributes.push(attribute);
    }
  }
  return placed.filter(({ attributes }) => attributes.length > 0);
}

/** Writes what an inspection measured to the handling unit or lot of each stock key (ADR-0026 decision 7). */
export function measuredAttributesPort(
  inventory: InventoryPorts,
): NonNullable<QualityPorts['recordMeasuredAttributes']> {
  return async (tx, { executeNested, branchId, subjects }) => {
    const trackingByKey = await readStockKeyTracking(
      tx,
      subjects.map((subject) => subject.stockKeyId),
    );
    const command = recordAttributesCommand({ branchId, ports: inventory });
    for (const subject of subjects) {
      const tracking = trackingByKey.get(subject.stockKeyId);
      if (tracking === undefined) {
        throw new Error(`Inventory does not know the inspected stock key ${subject.stockKeyId}.`);
      }
      for (const { target, attributes } of placeValues(
        subject,
        tracking,
        inventory.trackingDefinitions(),
      )) {
        await executeNested(command, {
          commandId: deriveCommandId(subject.commandId, target.kind),
          target,
          reasonCode: QUALITY_RESULT_REASON,
          attributes,
        });
      }
    }
  };
}
