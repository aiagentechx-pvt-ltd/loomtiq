import { stockAttributeSources } from '@loomtiq/contracts';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import { z } from 'zod';
import { messageKeySchema } from './message-key';
import { stockStateKeySchema } from './stock-state';

/** ADR-0028 D6: the longest chain of handling-unit types, one inside the next. */
export const MAX_CONTAINMENT_CHAIN = 5;

const attributeCodeSchema = stockStateKeySchema;
const handlingUnitTypeKeySchema = stockStateKeySchema;

const attributeOwners = ['lot', 'handling_unit'] as const;
export const attributeValueTypes = ['text', 'decimal', 'date', 'boolean', 'enumerated'] as const;

const allowedValueSchema = z.object({
  value: z.string().min(1, 'Value must not be empty.'),
  messageKey: messageKeySchema,
});

/** ADR-0037 D1: the value is so many of the numerator unit per one of the denominator unit. */
const conversionPairSchema = z.object({
  numeratorUnit: z.string(),
  denominatorUnit: z.string(),
});

export type ConversionPair = z.infer<typeof conversionPairSchema>;

function conversionPairProblem(code: string, pair: ConversionPair): string | undefined {
  const units = [pair.numeratorUnit, pair.denominatorUnit];
  const unknown = units.find((unit) => !isKnownUnit(unit));
  if (unknown !== undefined) {
    return `Attribute "${code}" names "${unknown}", which is not a known unit.`;
  }
  if (unitInfo(pair.numeratorUnit).dimension === unitInfo(pair.denominatorUnit).dimension) {
    return `Attribute "${code}" links ${pair.numeratorUnit} and ${pair.denominatorUnit}, which are of one dimension.`;
  }
  return undefined;
}

interface ConversionFields {
  readonly code: string;
  readonly valueType: string;
  readonly isConversionFactor: boolean;
  readonly conversionPair?: ConversionPair;
}

type FieldIssue = { path: string; message: string };

/** A conversion factor is a decimal that names its unit pair; nothing else carries a pair. */
function conversionFactorIssues({
  code,
  valueType,
  isConversionFactor,
  conversionPair,
}: ConversionFields): FieldIssue[] {
  if (!isConversionFactor) {
    if (conversionPair === undefined) return [];
    const message = `Attribute "${code}" has a unit pair but is not a conversion factor.`;
    return [{ path: 'conversionPair', message }];
  }
  const issues: FieldIssue[] = [];
  if (valueType !== 'decimal') {
    const message = `Attribute "${code}" is a conversion factor, so it must be decimal.`;
    issues.push({ path: 'valueType', message });
  }
  const pairProblem =
    conversionPair === undefined
      ? `Attribute "${code}" is a conversion factor and needs its unit pair.`
      : conversionPairProblem(code, conversionPair);
  if (pairProblem !== undefined) {
    issues.push({ path: 'conversionPair', message: pairProblem });
  }
  return issues;
}

const attributeDefinitionSchema = z
  .object({
    code: attributeCodeSchema,
    messageKey: messageKeySchema,
    appliesTo: z
      .array(z.enum(attributeOwners))
      .min(1, 'Applies to must list lot, handling_unit or both.'),
    valueType: z.enum(attributeValueTypes),
    unitCode: z.string().optional(),
    allowedValues: z.array(allowedValueSchema).optional(),
    sources: z.array(z.enum(stockAttributeSources)).min(1, 'Sources must list at least one.'),
    requiredAtReceipt: z.boolean().default(false),
    isAllocationKey: z.boolean().default(false),
    isConversionFactor: z.boolean().default(false),
    conversionPair: conversionPairSchema.optional(),
  })
  .superRefine((attribute, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    if (new Set(attribute.appliesTo).size !== attribute.appliesTo.length) {
      fail('appliesTo', 'Applies to lists a value more than once.');
    }
    if (new Set(attribute.sources).size !== attribute.sources.length) {
      fail('sources', 'Sources lists a value more than once.');
    }
    const isDecimal = attribute.valueType === 'decimal';
    if (isDecimal && attribute.unitCode === undefined) {
      fail('unitCode', 'A decimal attribute needs a unit code.');
    }
    if (!isDecimal && attribute.unitCode !== undefined) {
      fail('unitCode', 'Only a decimal attribute has a unit code.');
    }
    if (attribute.unitCode !== undefined && !isKnownUnit(attribute.unitCode)) {
      fail('unitCode', `Unit code "${attribute.unitCode}" is not a known unit.`);
    }
    const isEnumerated = attribute.valueType === 'enumerated';
    const valueCount = attribute.allowedValues?.length ?? 0;
    if (isEnumerated && valueCount === 0) {
      fail('allowedValues', 'An enumerated attribute lists at least one allowed value.');
    }
    if (!isEnumerated && attribute.allowedValues !== undefined) {
      fail('allowedValues', 'Only an enumerated attribute has allowed values.');
    }
    const values = attribute.allowedValues?.map((allowed) => allowed.value) ?? [];
    if (new Set(values).size !== values.length) {
      fail('allowedValues', 'Allowed values lists a value more than once.');
    }
    if (attribute.requiredAtReceipt && !attribute.appliesTo.includes('lot')) {
      fail(
        'requiredAtReceipt',
        'Only an attribute that applies to lots can be required at receipt.',
      );
    }
    conversionFactorIssues(attribute).forEach(({ path, message }) => fail(path, message));
  });

/** The pack topic `attribute-definitions`: the attributes a lot or a handling unit carries. */
export const attributeDefinitionsPackSchema = z
  .object({
    attributes: z.array(attributeDefinitionSchema).min(1, 'Attributes must list at least one.'),
  })
  .superRefine((pack, ctx) => {
    const codes = new Set<string>();
    pack.attributes.forEach((attribute, index) => {
      if (codes.has(attribute.code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['attributes', index, 'code'],
          message: `Attribute code "${attribute.code}" is listed more than once.`,
        });
      }
      codes.add(attribute.code);
    });
  });

const handlingUnitTypeSchema = z.object({
  key: handlingUnitTypeKeySchema,
  messageKey: messageKeySchema,
  maxContentKeys: z.number().int().min(0),
  mayContain: z.array(handlingUnitTypeKeySchema).default([]),
  requiredAttributes: z.array(attributeCodeSchema).default([]),
  attributes: z.array(attributeCodeSchema).optional(),
});

export type AttributeDefinition = z.infer<typeof attributeDefinitionSchema>;
export type HandlingUnitType = z.infer<typeof handlingUnitTypeSchema>;

/** Both tracking topics, as the host holds them after parsing. */
export type TrackingDefinitions = {
  attributes: AttributeDefinition[];
  handlingUnitTypes: HandlingUnitType[];
};

export type TrackingPackProblem = { path: (string | number)[]; message: string };

type Issue = { path: (string | number)[]; message: string };

/** Walks "may contain" links from every type; a link back to a type on the walk is a cycle. */
function containmentIssues(types: HandlingUnitType[]): Issue[] {
  const indexByKey = new Map(types.map((type, index) => [type.key, index]));
  const issues: Issue[] = [];
  const chainLengthByKey = new Map<string, number>();
  const onWalk = new Set<string>();

  function chainLength(type: HandlingUnitType): number {
    const known = chainLengthByKey.get(type.key);
    if (known !== undefined) return known;
    onWalk.add(type.key);
    let longestInside = 0;
    type.mayContain.forEach((childKey, position) => {
      const childIndex = indexByKey.get(childKey);
      if (childIndex === undefined) return;
      if (onWalk.has(childKey)) {
        issues.push({
          path: ['types', indexByKey.get(type.key) ?? 0, 'mayContain', position],
          message: `Type "${type.key}" may contain "${childKey}", which leads back to it.`,
        });
        return;
      }
      longestInside = Math.max(longestInside, chainLength(types[childIndex]));
    });
    onWalk.delete(type.key);
    chainLengthByKey.set(type.key, longestInside + 1);
    return longestInside + 1;
  }

  types.forEach((type, index) => {
    if (indexByKey.get(type.key) !== index) return;
    if (chainLength(type) > MAX_CONTAINMENT_CHAIN && issues.length === 0) {
      issues.push({
        path: ['types', index, 'mayContain'],
        message: `Type "${type.key}" starts a chain longer than ${MAX_CONTAINMENT_CHAIN} types.`,
      });
    }
  });
  return issues;
}

/** The pack topic `handling-unit-types`: what each kind of handling unit may hold. */
export const handlingUnitTypesPackSchema = z
  .object({
    types: z.array(handlingUnitTypeSchema).min(1, 'Types must list at least one.'),
  })
  .superRefine((pack, ctx) => {
    const keys = new Set<string>();
    pack.types.forEach((type, index) => {
      if (keys.has(type.key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['types', index, 'key'],
          message: `Type key "${type.key}" is listed more than once.`,
        });
      }
      keys.add(type.key);
    });
    pack.types.forEach((type, index) => {
      type.mayContain.forEach((childKey, position) => {
        if (keys.has(childKey)) return;
        ctx.addIssue({
          code: 'custom',
          path: ['types', index, 'mayContain', position],
          message: `Type "${type.key}" may contain "${childKey}", which is not a listed type.`,
        });
      });
    });
    containmentIssues(pack.types).forEach((issue) => ctx.addIssue({ code: 'custom', ...issue }));
  });

interface HandlingUnitAttributeIssueInput {
  readonly type: HandlingUnitType;
  readonly typeIndex: number;
  readonly field: 'requiredAttributes' | 'attributes';
  readonly codes: readonly string[];
  readonly attributesByCode: ReadonlyMap<string, AttributeDefinition>;
}

function handlingUnitAttributeIssues({
  type,
  typeIndex,
  field,
  codes,
  attributesByCode,
}: HandlingUnitAttributeIssueInput): TrackingPackProblem[] {
  const verb = field === 'requiredAttributes' ? 'requires' : 'carries';
  return codes.flatMap((code, position) => {
    const attribute = attributesByCode.get(code);
    const path = ['types', typeIndex, field, position];
    if (attribute === undefined) {
      return [
        {
          path,
          message: `Type "${type.key}" ${verb} "${code}", which is not defined.`,
        },
      ];
    }
    if (!attribute.appliesTo.includes('handling_unit')) {
      return [
        {
          path,
          message: `Type "${type.key}" ${verb} "${code}", which does not apply to handling units.`,
        },
      ];
    }
    return [];
  });
}

function requiredAttributesNotCarried(
  type: HandlingUnitType,
  typeIndex: number,
): TrackingPackProblem[] {
  if (type.attributes === undefined) {
    return [];
  }
  const carried = new Set(type.attributes);
  return type.requiredAttributes.flatMap((code, position) =>
    carried.has(code)
      ? []
      : [
          {
            path: ['types', typeIndex, 'requiredAttributes', position],
            message: `Type "${type.key}" requires "${code}", which it does not carry.`,
          },
        ],
  );
}

/** Cross-topic check: every attribute a type requires or carries is defined and can sit on a handling unit. */
export function checkTrackingPack(
  definitions: AttributeDefinition[],
  types: HandlingUnitType[],
): TrackingPackProblem[] {
  const attributesByCode = new Map(definitions.map((attribute) => [attribute.code, attribute]));
  return types.flatMap((type, index) => [
    ...handlingUnitAttributeIssues({
      type,
      typeIndex: index,
      field: 'requiredAttributes',
      codes: type.requiredAttributes,
      attributesByCode,
    }),
    ...(type.attributes === undefined
      ? []
      : handlingUnitAttributeIssues({
          type,
          typeIndex: index,
          field: 'attributes',
          codes: type.attributes,
          attributesByCode,
        })),
    ...requiredAttributesNotCarried(type, index),
  ]);
}
