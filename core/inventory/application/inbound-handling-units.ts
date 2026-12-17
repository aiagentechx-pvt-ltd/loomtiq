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
import type { TrackingDimensions } from '../infra/tracking-policy-repository';
import {
  attributeRow,
  definitionOf,
  policyOf,
  shownAttributeValue,
  trackingErrorOf,
  type InboundTracking,
} from './inbound-lots';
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
 * Refuses lines that cannot post, finds or makes every unit in the posting's branch,
 * then appends the stated attribute values. Unit ids come from the stored rows.
 */
export async function resolveInboundUnits(
  session: { readonly tx: AppDatabase; readonly stamp: WriteStamp; readonly branchId: string },
  tracking: InboundTracking,
  lines: readonly InboundUnitLine[],
): Promise<ResolvedInboundUnits> {
  const { definitions, policies } = tracking;
  refuseInboundUnitShape(lines, policies, definitions);
  const stored = await findOrCreateHandlingUnits(
    session.tx,
    session.stamp,
    lines.flatMap(({ handlingUnit }) =>
      handlingUnit === undefined
        ? []
        : [
            {
              branchId: session.branchId,
              code: handlingUnit.code,
              typeKey: handlingUnit.typeKey,
              parentHandlingUnitId: null,
            },
          ],
    ),
  );
  const units = lines.map((line, index) =>
    storedUnitOf(stored, { line, index, branchId: session.branchId }),
  );
  refuseMissingRequiredAttributes(lines, stored, definitions.handlingUnitTypes);
  await appendAttributeValues(session.tx, session.stamp, attributeRows(lines, units, definitions));
  return { units, unitsMade: [...stored.values()].filter((unit) => unit.made) };
}

function refuseInboundUnitShape(
  lines: readonly InboundUnitLine[],
  policies: ReadonlyMap<string, TrackingDimensions>,
  definitions: TrackingDefinitions,
): void {
  for (const [index, line] of lines.entries()) {
    const field = `lines.${index}`;
    refuseUnitPresence(field, line, policyOf(policies, line.itemId));
    if (line.handlingUnit !== undefined) {
      refuseUnitParentAndType(field, line.handlingUnit, definitions.handlingUnitTypes);
      refuseBadUnitAttributes(field, line.handlingUnit, definitions);
    }
  }
}

function refuseUnitPresence(
  field: string,
  line: InboundUnitLine,
  policy: TrackingDimensions,
): void {
  if (policy.handlingUnitTracked && line.handlingUnit === undefined) {
    refuseWith(trackingErrors.handlingUnitRequired, `${field}.handlingUnit`, line.itemId);
  }
  if (!policy.handlingUnitTracked && line.handlingUnit !== undefined) {
    refuseWith(
      trackingErrors.handlingUnitNotTracked,
      `${field}.handlingUnit`,
      line.handlingUnit.code,
    );
  }
}

function refuseUnitParentAndType(
  field: string,
  handlingUnit: HandlingUnitInput,
  types: readonly HandlingUnitType[],
): void {
  if (handlingUnit.parent !== null) {
    refuseWith(
      inventoryCommandErrors.notSupportedYet,
      `${field}.handlingUnit.parent`,
      handlingUnit.parent.code,
    );
  }
  if (!types.some((type) => type.key === handlingUnit.typeKey)) {
    refuse(`${field}.handlingUnit.typeKey`, HANDLING_UNIT_TYPE_UNKNOWN, handlingUnit.typeKey);
  }
}

function refuseBadUnitAttributes(
  field: string,
  handlingUnit: HandlingUnitInput,
  definitions: TrackingDefinitions,
): void {
  const [problem] = checkAttributeValues(definitions.attributes, {
    target: 'handling_unit',
    values: handlingUnit.attributes,
    handlingUnitTypeKey: handlingUnit.typeKey,
    handlingUnitTypes: definitions.handlingUnitTypes,
  });
  if (problem === undefined) {
    return;
  }
  refuseWith(
    trackingErrorOf(problem.problem),
    `${field}.handlingUnit.attributes.${problem.index}`,
    shownAttributeValue(problem, handlingUnit.attributes),
  );
}

/**
 * A unit belongs to the branch it was made in: a posting in another branch is refused here,
 * before any lock. A stored unit of another type, or a second line naming a new code with
 * another type, is refused too.
 */
function storedUnitOf(
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  placed: { line: InboundUnitLine; index: number; branchId: string },
): LineUnit {
  const { line, index, branchId } = placed;
  if (line.handlingUnit === undefined) {
    return null;
  }
  const { code, typeKey } = line.handlingUnit;
  const unit = stored.get(code);
  if (!unit) {
    throw new Error(`Handling unit ${code} was not returned.`);
  }
  if (unit.branchId !== branchId) {
    refuseWith(handlingUnitErrors.notHere, `lines.${index}.handlingUnit.code`, code);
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
    if (stored.get(handlingUnit.code)?.made !== true) {
      continue;
    }
    const required = types.find((type) => type.key === handlingUnit.typeKey)?.requiredAttributes;
    const missing = required?.find((code) => !sentByCode.get(handlingUnit.code)?.has(code));
    if (missing !== undefined) {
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
