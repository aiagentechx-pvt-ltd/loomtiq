import { signedQuantitySchema, type StockAttribute } from '@loomtiq/contracts';
import { isKnownUnit, unitDecimals } from '@loomtiq/quantity';
import { z } from 'zod';
import type { AttributeDefinition } from './tracking-pack';

export type AttributeTarget = 'lot' | 'handling_unit';

export interface AttributeValuesInput {
  readonly target: AttributeTarget;
  readonly values: readonly StockAttribute[];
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

function isValidDecimal(definition: AttributeDefinition, attribute: StockAttribute): boolean {
  const { unitCode } = definition;
  if (unitCode === undefined || !isKnownUnit(unitCode) || attribute.unit !== unitCode) {
    return false;
  }
  return (
    decimalValueSchema.safeParse(attribute.value).success &&
    decimalDigitsAfterPoint(attribute.value) <= unitDecimals(unitCode)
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

function problemOf(
  definition: AttributeDefinition | undefined,
  target: AttributeTarget,
  attribute: StockAttribute,
): AttributeValueProblem['problem'] | null {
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
  { target, values }: AttributeValuesInput,
): AttributeValueProblem[] {
  const definitionsByCode = new Map(definitions.map((definition) => [definition.code, definition]));
  return values.flatMap((attribute, index) => {
    const problem = problemOf(definitionsByCode.get(attribute.code), target, attribute);
    return problem === null ? [] : [{ index, attributeCode: attribute.code, problem }];
  });
}
