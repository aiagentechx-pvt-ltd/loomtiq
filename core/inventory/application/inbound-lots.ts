import {
  inventoryCommandErrors,
  trackingErrors,
  type LotInput,
  type StockAttribute,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { fixedDecimal } from '@loomtiq/decimal';
import { QUANTITY_PRECISION, QUANTITY_SCALE } from '@loomtiq/quantity';
import type { WriteStamp } from '@loomtiq/write';
import {
  checkAttributeValues,
  missingRequiredAtReceipt,
  type AttributeValueProblem,
} from '../domain/attribute-values';
import type { AttributeDefinition, TrackingDefinitions } from '../domain/tracking-pack';
import {
  appendAttributeValues,
  type AttributeValueToAppend,
} from '../infra/attribute-value-repository';
import { findOrCreateLots, type LotToStore, type StoredLot } from '../infra/lot-repository';
import type { TrackingDimensions } from '../infra/tracking-policy-repository';
import { refuseWith } from './line-support';

const UNTRACKED: TrackingDimensions = {
  lotTracked: false,
  expiryRequired: false,
  handlingUnitTracked: false,
};

const STATED_LOT_FACTS = [
  'originPartyId',
  'originLotCode',
  'manufactureDate',
  'expiryDate',
  'retestDate',
] as const;

/** The command array a refusal names unless the posting says otherwise. */
export const DEFAULT_LINES_FIELD = 'lines';

type StatedLotFact = (typeof STATED_LOT_FACTS)[number];

/** A receipt, opening or produced line, as far as lot resolution needs to see it. */
interface InboundLotLine {
  readonly itemId: string;
  readonly lot?: LotInput;
}

export interface MadeLot {
  readonly id: string;
  readonly code: string;
  readonly itemId: string;
}

export interface ResolvedInboundLots {
  readonly lotIds: readonly (string | null)[];
  readonly lotsMade: readonly MadeLot[];
}

/** The id at `index`, or a thrown error when resolution returned fewer lines than the command. */
export function lotIdOf(lotIds: readonly (string | null)[], index: number): string | null {
  const lotId = lotIds[index];
  if (lotId === undefined) {
    throw new Error(`Inbound line ${index} has no resolved lot.`);
  }
  return lotId;
}

interface LotSession {
  readonly tx: AppDatabase;
  readonly stamp: WriteStamp;
  /** The command array the lines come from, for refusal fields; `lines` unless stated. */
  readonly linesField?: string;
}

/** The pack definitions and each item's tracking policy, read once per posting. */
export interface InboundTracking {
  readonly definitions: TrackingDefinitions;
  readonly policies: ReadonlyMap<string, TrackingDimensions>;
}

/** What the lines of one posting are checked against, and the array a refusal names. */
interface LotChecks {
  readonly policies: ReadonlyMap<string, TrackingDimensions>;
  readonly definitions: readonly AttributeDefinition[];
  readonly linesField: string;
}

/**
 * Refuses lines that cannot post, finds or makes every lot, then appends the
 * stated attribute values. Lot ids come from the stored rows.
 */
export async function resolveInboundLots(
  session: LotSession,
  tracking: InboundTracking,
  lines: readonly InboundLotLine[],
): Promise<ResolvedInboundLots> {
  const checks: LotChecks = {
    policies: tracking.policies,
    definitions: tracking.definitions.attributes,
    linesField: session.linesField ?? DEFAULT_LINES_FIELD,
  };
  refuseInboundLotShape(lines, checks);
  const stored = await findOrCreateLots(session.tx, session.stamp, lotsToStore(lines));
  refuseJoinedLotFacts(lines, stored, checks.linesField);
  refuseMissingRequiredAttributes(lines, stored, checks);
  const lotIds = lotIdsOf(lines, stored);
  await appendAttributeValues(session.tx, session.stamp, attributeRows(lines, lotIds, checks));
  return { lotIds, lotsMade: madeLots(stored) };
}

export function policyOf(
  policies: ReadonlyMap<string, TrackingDimensions>,
  itemId: string,
): TrackingDimensions {
  return policies.get(itemId) ?? UNTRACKED;
}

function refuseInboundLotShape(
  lines: readonly InboundLotLine[],
  { policies, definitions, linesField }: LotChecks,
): void {
  for (const [index, line] of lines.entries()) {
    const field = `${linesField}.${index}`;
    const policy = policyOf(policies, line.itemId);
    refuseLotPresence(field, line, policy);
    if (line.lot !== undefined) {
      refuseLotFacts(field, line.lot, policy);
      refuseBadAttributes(field, definitions, line.lot);
    }
  }
}

function refuseLotPresence(field: string, line: InboundLotLine, policy: TrackingDimensions): void {
  if (policy.lotTracked && line.lot === undefined) {
    refuseWith(trackingErrors.lotRequired, `${field}.lot`, line.itemId);
  }
  if (!policy.lotTracked && line.lot !== undefined) {
    refuseWith(trackingErrors.lotNotTracked, `${field}.lot`, line.lot.code);
  }
}

function refuseLotFacts(field: string, lot: LotInput, policy: TrackingDimensions): void {
  if (lot.originPartyId !== null) {
    refuseWith(
      inventoryCommandErrors.notSupportedYet,
      `${field}.lot.originPartyId`,
      lot.originPartyId,
    );
  }
  if (policy.expiryRequired && lot.expiryDate === null) {
    refuseWith(trackingErrors.expiryRequired, `${field}.lot.expiryDate`, lot.code);
  }
}

export function trackingErrorOf(problem: AttributeValueProblem['problem']) {
  if (problem === 'attribute_not_defined') {
    return trackingErrors.attributeNotDefined;
  }
  if (problem === 'attribute_source_not_allowed') {
    return trackingErrors.attributeSourceNotAllowed;
  }
  return trackingErrors.attributeValueInvalid;
}

export function shownAttributeValue(
  problem: AttributeValueProblem,
  values: readonly StockAttribute[],
): string {
  const attribute = values[problem.index];
  if (attribute === undefined) {
    return problem.attributeCode;
  }
  if (problem.problem === 'attribute_source_not_allowed') {
    return attribute.source;
  }
  if (problem.problem === 'attribute_value_invalid') {
    return attribute.value;
  }
  return attribute.code;
}

function refuseBadAttributes(
  field: string,
  definitions: readonly AttributeDefinition[],
  lot: LotInput,
): void {
  const [problem] = checkAttributeValues(definitions, { target: 'lot', values: lot.attributes });
  if (problem === undefined) {
    return;
  }
  refuseWith(
    trackingErrorOf(problem.problem),
    `${field}.lot.attributes.${problem.index}`,
    shownAttributeValue(problem, lot.attributes),
  );
}

function lotsToStore(lines: readonly InboundLotLine[]): LotToStore[] {
  return lines.flatMap((line) =>
    line.lot === undefined ? [] : [lotToStore(line.itemId, line.lot)],
  );
}

function lotToStore(itemId: string, lot: LotInput): LotToStore {
  return {
    itemId,
    code: lot.code,
    originPartyId: lot.originPartyId,
    originLotCode: lot.originLotCode,
    manufactureDate: lot.manufactureDate,
    expiryDate: lot.expiryDate,
    retestDate: lot.retestDate,
  };
}

function requireStored(
  stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>,
  itemId: string,
  code: string,
): StoredLot {
  const found = stored.get(itemId)?.get(code);
  if (!found) {
    throw new Error(`Lot ${code} for item ${itemId} was not returned.`);
  }
  return found;
}

function refuseJoinedLotFacts(
  lines: readonly InboundLotLine[],
  stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>,
  linesField: string,
): void {
  for (const [index, line] of lines.entries()) {
    if (line.lot === undefined) {
      continue;
    }
    refuseDifferentFacts(
      `${linesField}.${index}.lot`,
      line.lot,
      requireStored(stored, line.itemId, line.lot.code),
    );
  }
}

function refuseDifferentFacts(field: string, stated: LotInput, stored: StoredLot): void {
  for (const fact of STATED_LOT_FACTS) {
    const statedValue = stated[fact];
    if (statedValue === null || statedValue === storedFact(stored, fact)) {
      continue;
    }
    refuseWith(trackingErrors.lotMismatch, `${field}.${fact}`, statedValue);
  }
}

function storedFact(stored: StoredLot, fact: StatedLotFact): string | null {
  return stored[fact];
}

function refuseMissingRequiredAttributes(
  lines: readonly InboundLotLine[],
  stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>,
  { definitions, linesField }: LotChecks,
): void {
  for (const [index, line] of lines.entries()) {
    if (line.lot === undefined) {
      continue;
    }
    const made = requireStored(stored, line.itemId, line.lot.code).made;
    if (!made) {
      continue;
    }
    const [missing] = missingRequiredAtReceipt(
      definitions,
      line.lot.attributes.map((attribute) => attribute.code),
    );
    if (missing !== undefined) {
      refuseWith(
        trackingErrors.attributeRequired,
        `${linesField}.${index}.lot.attributes`,
        missing,
      );
    }
  }
}

/** Ids from the rows `findOrCreateLots` read or inserted, never from the command. */
function lotIdsOf(
  lines: readonly InboundLotLine[],
  stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>,
): (string | null)[] {
  return lines.map((line) => {
    if (line.lot === undefined) {
      return null;
    }
    return requireStored(stored, line.itemId, line.lot.code).id;
  });
}

function madeLots(stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>): MadeLot[] {
  const made: MadeLot[] = [];
  for (const byCode of stored.values()) {
    for (const lot of byCode.values()) {
      if (lot.made) {
        made.push({ id: lot.id, code: lot.code, itemId: lot.itemId });
      }
    }
  }
  return made;
}

function attributeRows(
  lines: readonly InboundLotLine[],
  lotIds: readonly (string | null)[],
  { definitions, linesField }: LotChecks,
): AttributeValueToAppend[] {
  const rows: AttributeValueToAppend[] = [];
  for (const [index, line] of lines.entries()) {
    rows.push(...rowsOfLine({ line, lotId: lotIds[index], index, definitions, linesField }));
  }
  return rows;
}

function rowsOfLine(placed: {
  line: InboundLotLine;
  lotId: string | null | undefined;
  index: number;
  definitions: readonly AttributeDefinition[];
  linesField: string;
}): AttributeValueToAppend[] {
  const { line, lotId, index, definitions, linesField } = placed;
  if (line.lot === undefined) {
    return [];
  }
  if (lotId === undefined || lotId === null) {
    throw new Error(`Line ${index} names lot ${line.lot.code} but no lot id was resolved.`);
  }
  return line.lot.attributes.map((attribute, attributeIndex) =>
    attributeRow({
      owner: { lotId, handlingUnitId: null },
      definition: definitionOf(definitions, attribute.code),
      attribute,
      field: `${linesField}.${index}.lot.attributes.${attributeIndex}`,
      reasonCode: null,
    }),
  );
}

export function definitionOf(
  definitions: readonly AttributeDefinition[],
  code: string,
): AttributeDefinition {
  const found = definitions.find((definition) => definition.code === code);
  if (!found) {
    throw new Error(`Attribute ${code} passed checks but has no definition.`);
  }
  return found;
}

/** One value row for a lot or a handling unit; the owner ids come from stored rows. */
export function attributeRow(placed: {
  owner: Pick<AttributeValueToAppend, 'lotId' | 'handlingUnitId'>;
  definition: AttributeDefinition;
  attribute: StockAttribute;
  field: string;
  /** Null when a posting states the value; a measured value later states why it was recorded. */
  reasonCode: string | null;
}): AttributeValueToAppend {
  const { owner, definition, attribute, field, reasonCode } = placed;
  const columns = valueColumns(definition, attribute, field);
  return {
    ...owner,
    attributeCode: attribute.code,
    valueType: definition.valueType,
    source: attribute.source,
    reasonCode,
    ...columns,
  };
}

interface ValueColumns {
  readonly valueText: string | null;
  readonly valueDecimal: string | null;
  readonly valueUnit: string | null;
  readonly valueDate: string | null;
  readonly valueBool: boolean | null;
}

function valueColumns(
  definition: AttributeDefinition,
  attribute: StockAttribute,
  field: string,
): ValueColumns {
  const empty: ValueColumns = {
    valueText: null,
    valueDecimal: null,
    valueUnit: null,
    valueDate: null,
    valueBool: null,
  };
  if (definition.valueType === 'text' || definition.valueType === 'enumerated') {
    return { ...empty, valueText: attribute.value };
  }
  if (definition.valueType === 'date') {
    return { ...empty, valueDate: attribute.value };
  }
  if (definition.valueType === 'boolean') {
    return { ...empty, valueBool: booleanOf(attribute.value) };
  }
  return { ...empty, ...decimalColumns(attribute, field) };
}

function booleanOf(value: string): boolean {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  throw new Error(`Attribute boolean "${value}" is not true or false.`);
}

function decimalColumns(
  attribute: StockAttribute,
  field: string,
): { valueDecimal: string; valueUnit: string } {
  if (attribute.unit === undefined) {
    return refuseWith(trackingErrors.attributeValueInvalid, field, attribute.value);
  }
  try {
    return {
      valueDecimal: fixedDecimal(
        attribute.value,
        QUANTITY_PRECISION,
        QUANTITY_SCALE,
        'Attribute value',
      ),
      valueUnit: attribute.unit,
    };
  } catch (error) {
    if (error instanceof RangeError) {
      return refuseWith(trackingErrors.attributeValueInvalid, field, attribute.value);
    }
    throw error;
  }
}
