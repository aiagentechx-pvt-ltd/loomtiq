import { stockAttributeSources } from '@loomtiq/contracts';
import { isKnownUnit } from '@loomtiq/quantity';
import { z } from 'zod';
import { messageKeySchema } from './message-key';
import { stockStateKeySchema } from './stock-state';

/** ADR-0028 D6: the longest chain of handling-unit types, one inside the next. */
const MAX_CONTAINMENT_CHAIN = 5;

const attributeCodeSchema = stockStateKeySchema;
const handlingUnitTypeKeySchema = stockStateKeySchema;

const attributeOwners = ['lot', 'handling_unit'] as const;
const attributeValueTypes = ['text', 'decimal', 'date', 'boolean', 'enumerated'] as const;

const allowedValueSchema = z.object({
  value: z.string().min(1, 'Value must not be empty.'),
  messageKey: messageKeySchema,
});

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

/** Cross-topic check: every attribute a type requires is defined and can sit on a handling unit. */
export function checkTrackingPack(
  definitions: AttributeDefinition[],
  types: HandlingUnitType[],
): TrackingPackProblem[] {
  const attributesByCode = new Map(definitions.map((attribute) => [attribute.code, attribute]));
  const problems: TrackingPackProblem[] = [];
  types.forEach((type, index) => {
    type.requiredAttributes.forEach((code, position) => {
      const attribute = attributesByCode.get(code);
      const path = ['types', index, 'requiredAttributes', position];
      if (attribute === undefined) {
        problems.push({
          path,
          message: `Type "${type.key}" requires "${code}", which is not defined.`,
        });
      } else if (!attribute.appliesTo.includes('handling_unit')) {
        problems.push({
          path,
          message: `Type "${type.key}" requires "${code}", which does not apply to handling units.`,
        });
      }
    });
  });
  return problems;
}
