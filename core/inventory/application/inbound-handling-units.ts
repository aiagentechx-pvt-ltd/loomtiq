import {
  handlingUnitErrors,
  handlingUnitMessages,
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
  type HandlingUnitToStore,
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
const HANDLING_UNIT_IN_ANOTHER_PARENT =
  'The handling unit already exists outside this parent; only nesting changes its parent.';

const DEFAULT_LINES_FIELD = 'lines';

/** A receipt, opening or produced line, as far as handling-unit resolution needs to see it. */
interface InboundUnitLine {
  readonly itemId: string;
  readonly handlingUnit?: HandlingUnitInput;
}

/** The stored unit a line puts stock into, or null when the line names none. */
export type LineUnit = Pick<StoredHandlingUnit, 'id' | 'code' | 'typeKey'> | null;

export interface ResolvedInboundUnits {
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
  session: {
    readonly tx: AppDatabase;
    readonly stamp: WriteStamp;
    readonly branchId: string;
    /** The command array the lines come from, for refusal fields; `lines` unless stated. */
    readonly linesField?: string;
  },
  tracking: InboundTracking,
  lines: readonly InboundUnitLine[],
): Promise<ResolvedInboundUnits> {
  const { definitions, policies } = tracking;
  const linesField = session.linesField ?? DEFAULT_LINES_FIELD;
  refuseInboundUnitShape(lines, { policies, definitions, linesField });
  const stored = await findOrCreateHandlingUnits(
    session.tx,
    session.stamp,
    unitsToStore(lines, session.branchId),
  );
  const units = lines.map((line, index) =>
    storedUnitOf(stored, { line, index, branchId: session.branchId, linesField }),
  );
  refuseMissingRequiredAttributes(lines, stored, {
    types: definitions.handlingUnitTypes,
    linesField,
  });
  await appendAttributeValues(
    session.tx,
    session.stamp,
    attributeRows(lines, units, { definitions, linesField }),
  );
  return { units, unitsMade: [...stored.values()].filter((unit) => unit.made) };
}

/** Parents first: the first entry of a code wins, so a named parent is made with no parent. */
function unitsToStore(lines: readonly InboundUnitLine[], branchId: string): HandlingUnitToStore[] {
  const named = lines.flatMap(({ handlingUnit }) =>
    handlingUnit === undefined ? [] : [handlingUnit],
  );
  const parents = named.flatMap(({ parent }) =>
    parent === null
      ? []
      : [{ branchId, code: parent.code, typeKey: parent.typeKey, parentCode: null }],
  );
  const units = named.map(({ code, typeKey, parent }) => ({
    branchId,
    code,
    typeKey,
    parentCode: parent?.code ?? null,
  }));
  return [...parents, ...units];
}

function refuseInboundUnitShape(
  lines: readonly InboundUnitLine[],
  checked: {
    readonly policies: ReadonlyMap<string, TrackingDimensions>;
    readonly definitions: TrackingDefinitions;
    readonly linesField: string;
  },
): void {
  const { policies, definitions, linesField } = checked;
  for (const [index, line] of lines.entries()) {
    const field = `${linesField}.${index}`;
    refuseUnitPresence(field, line, policyOf(policies, line.itemId));
    if (line.handlingUnit !== undefined) {
      const unitField = `${field}.handlingUnit`;
      refuseUnitParentAndType(unitField, line.handlingUnit, definitions.handlingUnitTypes);
      refuseBadUnitAttributes(unitField, line.handlingUnit, definitions);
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

/** Refuses an unknown type and a wrong parent; `unitField` is the unit's own field. */
export function refuseUnitParentAndType(
  unitField: string,
  handlingUnit: HandlingUnitInput,
  types: readonly HandlingUnitType[],
): void {
  if (!types.some((type) => type.key === handlingUnit.typeKey)) {
    refuse(`${unitField}.typeKey`, HANDLING_UNIT_TYPE_UNKNOWN, handlingUnit.typeKey);
  }
  const { parent } = handlingUnit;
  if (parent === null) {
    return;
  }
  if (parent.code === handlingUnit.code) {
    refuse(`${unitField}.parent.code`, handlingUnitMessages.ownParent, parent.code);
  }
  const parentType = types.find((type) => type.key === parent.typeKey);
  if (parentType === undefined) {
    return refuse(`${unitField}.parent.typeKey`, HANDLING_UNIT_TYPE_UNKNOWN, parent.typeKey);
  }
  if (!parentType.mayContain.includes(handlingUnit.typeKey)) {
    refuseWith(handlingUnitErrors.nestingNotAllowed, `${unitField}.parent`, parent.typeKey);
  }
}

/** Refuses an attribute value the unit's type or its definition does not allow. */
export function refuseBadUnitAttributes(
  unitField: string,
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
    `${unitField}.attributes.${problem.index}`,
    shownAttributeValue(problem, handlingUnit.attributes),
  );
}

/**
 * A unit belongs to the branch it was made in: a posting in another branch is refused here,
 * before any lock. A stored unit of another type, or a second line naming a new code with
 * another type, is refused too, and so is a named parent that does not hold the unit.
 */
function storedUnitOf(
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  placed: { line: InboundUnitLine; index: number; branchId: string; linesField: string },
): LineUnit {
  const { line, index, branchId, linesField } = placed;
  const lineField = `${linesField}.${index}`;
  if (line.handlingUnit === undefined) {
    return null;
  }
  const { code, typeKey, parent } = line.handlingUnit;
  const unit = returnedUnit(stored, code);
  if (unit.branchId !== branchId) {
    refuseWith(handlingUnitErrors.notHere, `${lineField}.handlingUnit.code`, code);
  }
  if (unit.typeKey !== typeKey) {
    refuseWith(handlingUnitErrors.typeMismatch, `${lineField}.handlingUnit.typeKey`, typeKey);
  }
  if (parent !== null) {
    refuseWrongParent(unit, { parent: returnedUnit(stored, parent.code), named: parent, placed });
  }
  return { id: unit.id, code: unit.code, typeKey: unit.typeKey };
}

function returnedUnit(
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  code: string,
): StoredHandlingUnit {
  const unit = stored.get(code);
  if (!unit) {
    throw new Error(`Handling unit ${code} was not returned.`);
  }
  return unit;
}

/**
 * A parent of another branch or type is refused. A parent is set only on a unit made here;
 * a stored unit with no parent or another one is refused, naming its current parent's id.
 */
function refuseWrongParent(
  unit: StoredHandlingUnit,
  nesting: {
    parent: StoredHandlingUnit;
    named: { readonly code: string; readonly typeKey: string };
    placed: { index: number; branchId: string; linesField: string };
  },
): void {
  const { parent, named, placed } = nesting;
  const field = `${placed.linesField}.${placed.index}.handlingUnit.parent`;
  if (parent.branchId !== placed.branchId) {
    refuseWith(handlingUnitErrors.notHere, `${field}.code`, named.code);
  }
  if (parent.typeKey !== named.typeKey) {
    refuseWith(handlingUnitErrors.typeMismatch, `${field}.typeKey`, named.typeKey);
  }
  if (unit.parentHandlingUnitId !== parent.id) {
    refuse(field, HANDLING_UNIT_IN_ANOTHER_PARENT, unit.parentHandlingUnitId ?? 'none');
  }
}

/** A unit made here needs each required attribute on at least one of the lines that name it. */
function refuseMissingRequiredAttributes(
  lines: readonly InboundUnitLine[],
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  rules: { readonly types: readonly HandlingUnitType[]; readonly linesField: string },
): void {
  const { types, linesField } = rules;
  const sentByCode = new Map<string, Set<string>>();
  for (const { handlingUnit } of lines) {
    if (handlingUnit !== undefined) {
      const sent = sentByCode.get(handlingUnit.code) ?? new Set<string>();
      handlingUnit.attributes.forEach((attribute) => sent.add(attribute.code));
      sentByCode.set(handlingUnit.code, sent);
    }
  }
  const checked = new Set<string>();
  for (const { code, typeKey, field } of namedUnits(lines, linesField)) {
    const firstNamed = !checked.has(code);
    checked.add(code);
    if (!firstNamed || stored.get(code)?.made !== true) {
      continue;
    }
    const required = types.find((type) => type.key === typeKey)?.requiredAttributes;
    const missing = required?.find((attributeCode) => !sentByCode.get(code)?.has(attributeCode));
    if (missing !== undefined) {
      refuseWith(trackingErrors.attributeRequired, field, missing);
    }
  }
}

/** Each line's unit, then its parent, with the field a missing attribute is refused at. */
function namedUnits(lines: readonly InboundUnitLine[], linesField: string) {
  return lines.flatMap(({ handlingUnit }, index) => {
    if (handlingUnit === undefined) {
      return [];
    }
    const { code, typeKey, parent } = handlingUnit;
    const unit = { code, typeKey, field: `${linesField}.${index}.handlingUnit.attributes` };
    const parentField = `${linesField}.${index}.handlingUnit.parent`;
    return parent === null ? [unit] : [unit, { ...parent, field: parentField }];
  });
}

function attributeRows(
  lines: readonly InboundUnitLine[],
  units: readonly LineUnit[],
  named: { readonly definitions: TrackingDefinitions; readonly linesField: string },
): AttributeValueToAppend[] {
  const { definitions, linesField } = named;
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
        field: `${linesField}.${index}.handlingUnit.attributes.${attributeIndex}`,
        reasonCode: null,
      }),
    );
  });
}
