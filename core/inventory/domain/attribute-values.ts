import { signedQuantitySchema, type StockAttribute } from '@loomtiq/contracts';
import { fixedDecimal } from '@loomtiq/decimal';
import { isKnownUnit, QUANTITY_PRECISION, QUANTITY_SCALE, unitDecimals } from '@loomtiq/quantity';
import { z } from 'zod';
import type { AttributeDefinition, HandlingUnitType } from './tracking-pack';

export type AttributeTarget = 'lot' | 'handling_unit';

export interface AttributeValuesInput {
  readonly target: AttributeTarget;
  readonly values: readonly StockAttribute[];
  /** When the target is a handling unit, the type key limits values only when that type's `attributes` array is present. */
  readonly handlingUnitTypeKey?: string;
  readonly handlingUnitTypes?: readonly HandlingUnitType[];
}

/** One attribute value that breaks its definition, by its place in the sent list. */
export interface AttributeValueProblem {
  readonly index: number;
  readonly attributeCode: string;
  readonly problem:
    'attribute_not_defined' | 'attribute_source_not_allowed' | 'attribute_value_invalid';
}

const decimalValueSchema = signedQuantitySchema.shape.value;
const dateValueSchema = z.iso.date();
const booleanValues = ['true', 'false'];

function decimalDigitsAfterPoint(value: string): number {
  return value.split('.')[1]?.length ?? 0;
}

/**
 * The column is NUMERIC(20,6), so a value padded to 6 decimal places can overflow it. That is an
 * invalid value, not a database error. The contract refuses it first; a pack or an import may not.
 */
function fitsQuantityColumn(value: string): boolean {
  try {
    fixedDecimal(value, QUANTITY_PRECISION, QUANTITY_SCALE, 'Attribute value');
    return true;
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
}

function isValidDecimal(definition: AttributeDefinition, attribute: StockAttribute): boolean {
  const { unitCode } = definition;
  if (unitCode === undefined || !isKnownUnit(unitCode) || attribute.unit !== unitCode) {
    return false;
  }
  return (
    decimalValueSchema.safeParse(attribute.value).success &&
    decimalDigitsAfterPoint(attribute.value) <= unitDecimals(unitCode) &&
    fitsQuantityColumn(attribute.value)
  );
}

function isValidValue(definition: AttributeDefinition, attribute: StockAttribute): boolean {
  if (definition.valueType === 'decimal') {
    return isValidDecimal(definition, attribute);
  }
  if (attribute.unit !== undefined) {
    return false;
  }
  switch (definition.valueType) {
    case 'date':
      return dateValueSchema.safeParse(attribute.value).success;
    case 'boolean':
      return booleanValues.includes(attribute.value);
    case 'enumerated':
      return (
        definition.allowedValues?.some((allowed) => allowed.value === attribute.value) ?? false
      );
    case 'text':
      return attribute.value.length > 0;
  }
}

function typeListsAttribute(
  typeKey: string | undefined,
  attributeCode: string,
  handlingUnitTypes: readonly HandlingUnitType[],
): boolean {
  if (typeKey === undefined) {
    return true;
  }
  const type = handlingUnitTypes.find((candidate) => candidate.key === typeKey);
  if (type === undefined) {
    return false;
  }
  if (type.attributes === undefined) {
    return true;
  }
  return type.attributes.includes(attributeCode);
}

interface AttributeValueCheck {
  readonly definition: AttributeDefinition | undefined;
  readonly target: AttributeTarget;
  readonly attribute: StockAttribute;
  readonly handlingUnitTypeKey: string | undefined;
  readonly handlingUnitTypes: readonly HandlingUnitType[];
}

function problemOf(check: AttributeValueCheck): AttributeValueProblem['problem'] | null {
  const { definition, target, attribute, handlingUnitTypeKey, handlingUnitTypes } = check;
  if (
    target === 'handling_unit' &&
    !typeListsAttribute(handlingUnitTypeKey, attribute.code, handlingUnitTypes)
  ) {
    return 'attribute_not_defined';
  }
  if (definition === undefined || !definition.appliesTo.includes(target)) {
    return 'attribute_not_defined';
  }
  if (!definition.sources.includes(attribute.source)) {
    return 'attribute_source_not_allowed';
  }
  return isValidValue(definition, attribute) ? null : 'attribute_value_invalid';
}

/** Every attribute value that breaks the pack's definitions, in sent order; empty when all fit. */
export function checkAttributeValues(
  definitions: readonly AttributeDefinition[],
  input: AttributeValuesInput,
): AttributeValueProblem[] {
  const { target, values, handlingUnitTypeKey, handlingUnitTypes = [] } = input;
  const definitionsByCode = new Map(definitions.map((definition) => [definition.code, definition]));
  return values.flatMap((attribute, index) => {
    const problem = problemOf({
      definition: definitionsByCode.get(attribute.code),
      target,
      attribute,
      handlingUnitTypeKey,
      handlingUnitTypes,
    });
    return problem === null ? [] : [{ index, attributeCode: attribute.code, problem }];
  });
}

/** Lot attribute codes required at receipt that `sentCodes` does not include, in definition order. */
export function missingRequiredAtReceipt(
  definitions: readonly AttributeDefinition[],
  sentCodes: readonly string[],
): string[] {
  const sent = new Set(sentCodes);
  return definitions.flatMap((definition) => {
    if (!definition.requiredAtReceipt || !definition.appliesTo.includes('lot')) {
      return [];
    }
    return sent.has(definition.code) ? [] : [definition.code];
  });
}
