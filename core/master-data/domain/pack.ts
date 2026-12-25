import { itemAttributeValueTypes, itemMasterLimits } from '@loomtiq/contracts';
import { isKnownUnit } from '@loomtiq/quantity';
import { z } from 'zod';

/** Starts with a letter or digit, so that every pack code is also a code the item contract accepts. */
const packCodeSchema = z
  .string()
  .min(1, 'Code is required.')
  .max(
    itemMasterLimits.codeLength,
    `Code must be at most ${itemMasterLimits.codeLength} characters.`,
  )
  .regex(
    /^[a-z0-9][a-z0-9_]*$/,
    'Code uses lowercase letters, digits and underscores, and starts with a letter or digit.',
  );

const messageKeySchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,
    'Message key is dotted words, for example "pack.name.group.key".',
  );

const attributeOwners = ['item', 'variant'] as const;

/** A save trims a value and limits its length, so it could never match these allowed values. */
const allowedValueSchema = z
  .object({
    value: z.string().min(1, 'Value must not be empty.'),
    messageKey: messageKeySchema,
  })
  .superRefine(({ value, messageKey }, ctx) => {
    if (value !== value.trim()) {
      const message = `Allowed value "${value}" starts or ends with a space.`;
      ctx.addIssue({ code: 'custom', path: ['value'], message });
    }
    // The contract counts characters this way too: an emoji is one, not two.
    if ([...value].length > itemMasterLimits.attributeTextLength) {
      const message = `The allowed value of "${messageKey}" is longer than ${itemMasterLimits.attributeTextLength} characters.`;
      ctx.addIssue({ code: 'custom', path: ['value'], message });
    }
  });

const attributeFieldsSchema = z.object({
  code: packCodeSchema,
  messageKey: messageKeySchema,
  appliesTo: z.array(z.enum(attributeOwners)).min(1, 'Applies to must list item, variant or both.'),
  valueType: z.enum(itemAttributeValueTypes),
  unitCode: z.string().optional(),
  allowedValues: z.array(allowedValueSchema).optional(),
});

type AttributeFields = z.infer<typeof attributeFieldsSchema>;

/** Names each value that `values` holds more than once, or null when it holds none. */
function repeatProblem(listName: string, values: readonly string[]): string | null {
  const repeated = new Set(values.filter((value, index) => values.indexOf(value) < index));
  if (repeated.size === 0) {
    return null;
  }
  const names = [...repeated].map((value) => `"${value}"`).join(', ');
  return `${listName} lists ${names} more than once.`;
}

function unitProblem({ valueType, unitCode }: AttributeFields): string | null {
  if (valueType !== 'decimal') {
    return unitCode === undefined ? null : 'Only a decimal attribute has a unit code.';
  }
  if (unitCode === undefined) {
    return 'A decimal attribute needs a unit code.';
  }
  return isKnownUnit(unitCode) ? null : `Unit code "${unitCode}" is not a known unit.`;
}

function allowedValuesProblem({ valueType, allowedValues }: AttributeFields): string | null {
  if (valueType !== 'enumerated') {
    return allowedValues === undefined ? null : 'Only an enumerated attribute has allowed values.';
  }
  const values = allowedValues?.map((allowed) => allowed.value) ?? [];
  if (values.length === 0) {
    return 'An enumerated attribute lists at least one allowed value.';
  }
  return repeatProblem('Allowed values', values);
}

const attributeDefinitionSchema = attributeFieldsSchema.superRefine((attribute, ctx) => {
  const problems = {
    appliesTo: repeatProblem('Applies to', attribute.appliesTo),
    unitCode: unitProblem(attribute),
    allowedValues: allowedValuesProblem(attribute),
  };
  for (const [field, message] of Object.entries(problems)) {
    if (message !== null) {
      ctx.addIssue({ code: 'custom', path: [field], message });
    }
  }
});

const itemClassSchema = z.object({
  code: packCodeSchema,
  messageKey: messageKeySchema,
  requiredAttributes: z
    .array(packCodeSchema)
    .superRefine((codes, ctx) => {
      const message = repeatProblem('Required attributes', codes);
      if (message !== null) {
        ctx.addIssue({ code: 'custom', message });
      }
    })
    .default([]),
});

function indexesOfRepeatedCodes(rows: readonly { code: string }[]): number[] {
  const codes = rows.map((row) => row.code);
  return codes.flatMap((code, index) => (codes.indexOf(code) < index ? [index] : []));
}

/** The pack topic `attribute-definitions`: the attributes an item or a variant carries. */
export const attributeDefinitionsPackSchema = z
  .object({
    attributes: z.array(attributeDefinitionSchema).min(1, 'Attributes must list at least one.'),
  })
  .superRefine((pack, ctx) => {
    indexesOfRepeatedCodes(pack.attributes).forEach((index) =>
      ctx.addIssue({
        code: 'custom',
        path: ['attributes', index, 'code'],
        message: `Attribute code "${pack.attributes[index]?.code}" is listed more than once.`,
      }),
    );
  });

/** The pack topic `item-classes`: the flat list of classes, each with the attributes it requires. */
export const itemClassesPackSchema = z
  .object({ classes: z.array(itemClassSchema).min(1, 'Classes must list at least one.') })
  .superRefine((pack, ctx) => {
    indexesOfRepeatedCodes(pack.classes).forEach((index) =>
      ctx.addIssue({
        code: 'custom',
        path: ['classes', index, 'code'],
        message: `Class code "${pack.classes[index]?.code}" is listed more than once.`,
      }),
    );
  });

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const masterDataPackTopics = {
  'attribute-definitions': attributeDefinitionsPackSchema,
  'item-classes': itemClassesPackSchema,
};

export type ItemAttributeDefinition = z.infer<typeof attributeDefinitionSchema>;
export type ItemClass = z.infer<typeof itemClassSchema>;

/** Both topics, as the host holds them after parsing. */
export type ItemDefinitionTopics = {
  attributes: ItemAttributeDefinition[];
  classes: ItemClass[];
};

export type MasterDataPackProblem = { path: (string | number)[]; message: string };

/** Cross-topic check: every attribute a class requires is defined. */
export function checkMasterDataPack(topics: ItemDefinitionTopics): MasterDataPackProblem[] {
  const definedCodes = new Set(topics.attributes.map((attribute) => attribute.code));
  return topics.classes.flatMap((itemClass, classIndex) =>
    itemClass.requiredAttributes.flatMap((code, position) =>
      definedCodes.has(code)
        ? []
        : [
            {
              path: ['classes', classIndex, 'requiredAttributes', position],
              message: `Class "${itemClass.code}" requires "${code}", which is not defined.`,
            },
          ],
    ),
  );
}
