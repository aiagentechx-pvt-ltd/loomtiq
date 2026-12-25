import { z } from 'zod';
import type { AttributeInput, AttributeValue } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { unitDecimals } from '@loomtiq/quantity';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type FieldError,
} from '@loomtiq/write';
import type { ItemAttributeDefinition, ItemDefinitionTopics } from '../domain/pack';
import type { AttributeSubject, AttributeValueToAppend } from '../infra/attribute-value-repository';

const dateValueSchema = z.iso.date();

const noValue = {
  valueText: null,
  valueDecimal: null,
  valueUnit: null,
  valueDate: null,
  valueBool: null,
};

/** A sent value that fits its definition. */
interface AcceptedAttribute {
  readonly definition: ItemAttributeDefinition;
  readonly sent: AttributeInput;
}

/**
 * Pairs each sent value with its definition. One refusal lists every value that does not fit.
 * Without the host's definitions nothing can be checked, so sending a value is a wiring error.
 */
export function acceptItemAttributes(
  definitions: ItemDefinitionTopics | undefined,
  sentValues: readonly AttributeInput[] = [],
): AcceptedAttribute[] {
  if (sentValues.length === 0) {
    return [];
  }
  if (!definitions) {
    throw new Error('Item attributes cannot be saved: the host supplied no `definitions`.');
  }
  const byCode = new Map(definitions.attributes.map((attribute) => [attribute.code, attribute]));
  const accepted: AcceptedAttribute[] = [];
  const refusals: FieldError[] = [];
  sentValues.forEach((sent, index) => {
    const definition = byCode.get(sent.code);
    const refusal = refusalOf(definition, sent);
    if (refusal) {
      refusals.push({ ...refusal, field: `attributes[${index}].${refusal.field}` });
    } else if (definition) {
      accepted.push({ definition, sent });
    }
  });
  if (refusals.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: refusals,
    });
  }
  return accepted;
}

function refusalOf(
  definition: ItemAttributeDefinition | undefined,
  sent: AttributeInput,
): FieldError | null {
  if (!definition) {
    return { field: 'code', message: `Attribute "${sent.code}" is not defined.` };
  }
  if (!definition.appliesTo.includes('item')) {
    return { field: 'code', message: `Attribute "${sent.code}" does not apply to an item.` };
  }
  if (sent.value === null) {
    return null;
  }
  return unitRefusal(definition, sent) ?? valueRefusal(definition, sent.value);
}

function unitRefusal(
  { code, unitCode }: ItemAttributeDefinition,
  { unit }: AttributeInput,
): FieldError | null {
  if (unit === (unitCode ?? null)) {
    return null;
  }
  const message =
    unitCode === undefined
      ? `Attribute "${code}" has no unit, but "${unit}" was sent.`
      : `Attribute "${code}" is measured in ${unitCode}.`;
  return { field: 'unit', message };
}

function valueRefusal(
  definition: ItemAttributeDefinition,
  value: string | boolean,
): FieldError | null {
  const expected = expectedValue(definition, value);
  return expected === null
    ? null
    : { field: 'value', message: `Attribute "${definition.code}" ${expected}` };
}

/** What the definition asks for, when the value is something else. */
function expectedValue(
  definition: ItemAttributeDefinition,
  value: string | boolean,
): string | null {
  if (definition.valueType === 'boolean') {
    return typeof value === 'boolean' ? null : 'is true or false.';
  }
  if (typeof value === 'boolean') {
    return 'is not true or false.';
  }
  switch (definition.valueType) {
    case 'decimal':
      return expectedDecimalPlaces(definition, value);
    case 'date':
      return dateValueSchema.safeParse(value).success ? null : 'is a date, YYYY-MM-DD.';
    case 'enumerated':
      return definition.allowedValues?.some((allowed) => allowed.value === value)
        ? null
        : `does not allow "${value}".`;
    case 'text':
      return null;
  }
}

/** The contract already refused a value with a unit that is no decimal or too large to store. */
function expectedDecimalPlaces(
  { unitCode }: ItemAttributeDefinition,
  value: string,
): string | null {
  if (unitCode === undefined) {
    return 'has no unit in its definition.';
  }
  const allowed = unitDecimals(unitCode);
  return parseDecimal(value).decimalPlaces() <= allowed
    ? null
    : `has at most ${allowed} decimal places.`;
}

export function attributeRows(
  accepted: readonly AcceptedAttribute[],
  subject: AttributeSubject & { subjectVersion: number },
): AttributeValueToAppend[] {
  return accepted.map(({ definition, sent }) => ({
    ...subject,
    attributeCode: definition.code,
    valueType: definition.valueType,
    cleared: sent.value === null,
    ...valueColumns(definition, sent),
    reason: sent.reason || null,
  }));
}

function valueColumns(definition: ItemAttributeDefinition, { value, unit }: AttributeInput) {
  if (value === null) {
    return noValue;
  }
  if (typeof value === 'boolean') {
    return { ...noValue, valueBool: value };
  }
  switch (definition.valueType) {
    case 'decimal':
      return { ...noValue, valueDecimal: value, valueUnit: unit };
    case 'date':
      return { ...noValue, valueDate: value };
    default:
      return { ...noValue, valueText: value };
  }
}

/** One audit field per sent code, and one for its reason. The prefixes keep a code from naming a column. */
export function attributeAuditFields(
  sentValues: readonly AttributeInput[] | undefined,
  values: { before?: readonly AttributeValue[]; after: readonly AttributeValue[] },
): AuditedRow['fields'] {
  return (sentValues ?? []).flatMap(({ code, reason }) => [
    {
      field: `attribute_${code}`,
      ...(values.before ? { before: shownValue(values.before, code) } : {}),
      after: shownValue(values.after, code),
    },
    ...(!reason ? [] : [{ field: `reason_for_${code}`, after: reason }]),
  ]);
}

function shownValue(values: readonly AttributeValue[], code: string): string | boolean | null {
  const current = values.find((attribute) => attribute.code === code);
  if (!current) {
    return null;
  }
  return current.valueType === 'decimal' ? `${current.value} ${current.unit}` : current.value;
}
