import {
  handlingUnitErrors,
  inventoryCommandErrors,
  trackingErrors,
  type HandlingUnitInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { WriteStamp } from '@loomtiq/write';
import { checkAttributeValues } from '../domain/attribute-values';
import type { HandlingUnitType, TrackingDefinitions } from '../domain/tracking-pack';
import {
  appendAttributeValues,
  type AttributeValueToAppend,
} from '../infra/attribute-value-repository';
import {
  findOrCreateHandlingUnits,
  type StoredHandlingUnit,
} from '../infra/handling-unit-repository';
import {
  findTrackingDimensionsForItems,
  type TrackingDimensions,
} from '../infra/tracking-policy-repository';
import { attributeRow, definitionOf, shownAttributeValue, trackingErrorOf } from './inbound-lots';
import { refuse, refuseWith } from './line-support';

const HANDLING_UNIT_TYPE_UNKNOWN = 'The handling unit type is not one of the pack types.';

/** A receipt or opening line, as far as handling-unit resolution needs to see it. */
interface InboundUnitLine {
  readonly itemId: string;
  readonly handlingUnit?: HandlingUnitInput;
}

/** The stored unit a line puts stock into, or null when the line names none. */
export type LineUnit = Pick<StoredHandlingUnit, 'id' | 'code' | 'typeKey'> | null;

interface ResolvedInboundUnits {
  readonly units: readonly LineUnit[];
  readonly unitsMade: readonly StoredHandlingUnit[];
}

/** The unit at `index`, or a thrown error when resolution returned fewer lines than the command. */
export function lineUnitOf(units: readonly LineUnit[], index: number): LineUnit {
  const unit = units[index];
  if (unit === undefined) {
    throw new Error(`Inbound line ${index} has no resolved handling unit.`);
  }
  return unit;
}

/**
 * Reads tracking once, refuses lines that cannot post, finds or makes every unit,
 * then appends the stated attribute values. Unit ids come from the stored rows.
 */
export async function resolveInboundUnits(
  session: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
  definitions: TrackingDefinitions,
  lines: readonly InboundUnitLine[],
): Promise<ResolvedInboundUnits> {
  const policies = await findTrackingDimensionsForItems(
    session.tx,
    lines.map((line) => line.itemId),
  );
  for (const [index, line] of lines.entries()) {
    refuseUnitShape(`lines.${index}`, line, { policy: policies.get(line.itemId), definitions });
  }
  const stored = await findOrCreateHandlingUnits(
    session.tx,
    session.stamp,
    lines.flatMap(({ handlingUnit }) =>
      handlingUnit === undefined
        ? []
        : [{ code: handlingUnit.code, typeKey: handlingUnit.typeKey, parentHandlingUnitId: null }],
    ),
  );
  const units = lines.map((line, index) => storedUnitOf(stored, line, index));
  refuseMissingRequiredAttributes(lines, stored, definitions.handlingUnitTypes);
  await appendAttributeValues(session.tx, session.stamp, attributeRows(lines, units, definitions));
  return { units, unitsMade: [...stored.values()].filter((unit) => unit.made) };
}

function refuseUnitShape(
  field: string,
  line: InboundUnitLine,
  tracking: { policy: TrackingDimensions | undefined; definitions: TrackingDefinitions },
): void {
  const { handlingUnit } = line;
  const tracked = tracking.policy?.handlingUnitTracked ?? false;
  if (handlingUnit === undefined) {
    if (tracked) {
      refuseWith(trackingErrors.handlingUnitRequired, `${field}.handlingUnit`, line.itemId);
    }
    return;
  }
  if (!tracked) {
    refuseWith(trackingErrors.handlingUnitNotTracked, `${field}.handlingUnit`, handlingUnit.code);
  }
  if (handlingUnit.parent !== null) {
    refuseWith(
      inventoryCommandErrors.notSupportedYet,
      `${field}.handlingUnit.parent`,
      handlingUnit.parent.code,
    );
  }
  const { attributes, handlingUnitTypes } = tracking.definitions;
  if (!handlingUnitTypes.some((type) => type.key === handlingUnit.typeKey)) {
    refuse(`${field}.handlingUnit.typeKey`, HANDLING_UNIT_TYPE_UNKNOWN, handlingUnit.typeKey);
  }
  const [problem] = checkAttributeValues(attributes, {
    target: 'handling_unit',
    values: handlingUnit.attributes,
    handlingUnitTypeKey: handlingUnit.typeKey,
    handlingUnitTypes,
  });
  if (problem !== undefined) {
    refuseWith(
      trackingErrorOf(problem.problem),
      `${field}.handlingUnit.attributes.${problem.index}`,
      shownAttributeValue(problem, handlingUnit.attributes),
    );
  }
}

/** A stored unit of another type, or a second line naming a new code with another type, is refused. */
function storedUnitOf(
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  line: InboundUnitLine,
  index: number,
): LineUnit {
  if (line.handlingUnit === undefined) {
    return null;
  }
  const { code, typeKey } = line.handlingUnit;
  const unit = stored.get(code);
  if (!unit) {
    throw new Error(`Handling unit ${code} was not returned.`);
  }
  if (unit.typeKey !== typeKey) {
    refuseWith(handlingUnitErrors.typeMismatch, `lines.${index}.handlingUnit.typeKey`, typeKey);
  }
  return { id: unit.id, code: unit.code, typeKey: unit.typeKey };
}

/** A unit made here needs each required attribute on at least one of the lines that name it. */
function refuseMissingRequiredAttributes(
  lines: readonly InboundUnitLine[],
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  types: readonly HandlingUnitType[],
): void {
  const sentByCode = new Map<string, Set<string>>();
  for (const { handlingUnit } of lines) {
    if (handlingUnit !== undefined) {
      const sent = sentByCode.get(handlingUnit.code) ?? new Set<string>();
      handlingUnit.attributes.forEach((attribute) => sent.add(attribute.code));
      sentByCode.set(handlingUnit.code, sent);
    }
  }
  const checked = new Set<string>();
  for (const [index, { handlingUnit }] of lines.entries()) {
    if (handlingUnit === undefined || checked.has(handlingUnit.code)) {
      continue;
    }
    checked.add(handlingUnit.code);
    const required = types.find((type) => type.key === handlingUnit.typeKey)?.requiredAttributes;
    const missing = required?.find((code) => !sentByCode.get(handlingUnit.code)?.has(code));
    if (stored.get(handlingUnit.code)?.made === true && missing !== undefined) {
      refuseWith(
        trackingErrors.attributeRequired,
        `lines.${index}.handlingUnit.attributes`,
        missing,
      );
    }
  }
}

function attributeRows(
  lines: readonly InboundUnitLine[],
  units: readonly LineUnit[],
  definitions: TrackingDefinitions,
): AttributeValueToAppend[] {
  return lines.flatMap((line, index) => {
    const unit = lineUnitOf(units, index);
    if (unit === null || line.handlingUnit === undefined) {
      return [];
    }
    return line.handlingUnit.attributes.map((attribute, attributeIndex) =>
      attributeRow({
        owner: { lotId: null, handlingUnitId: unit.id },
        definition: definitionOf(definitions.attributes, attribute.code),
        attribute,
        field: `lines.${index}.handlingUnit.attributes.${attributeIndex}`,
      }),
    );
  });
}
