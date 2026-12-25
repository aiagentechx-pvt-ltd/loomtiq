import { itemMasterLimits } from '@loomtiq/contracts';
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
const attributeValueTypes = ['text', 'decimal', 'date', 'boolean', 'enumerated'] as const;

const allowedValueSchema = z.object({
  value: z.string().min(1, 'Value must not be empty.'),
  messageKey: messageKeySchema,
});

const attributeDefinitionSchema = z
  .object({
    code: packCodeSchema,
    messageKey: messageKeySchema,
    appliesTo: z
      .array(z.enum(attributeOwners))
      .min(1, 'Applies to must list item, variant or both.'),
    valueType: z.enum(attributeValueTypes),
    unitCode: z.string().optional(),
    allowedValues: z.array(allowedValueSchema).optional(),
  })
  .superRefine((attribute, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    if (new Set(attribute.appliesTo).size !== attribute.appliesTo.length) {
      fail('appliesTo', 'Applies to lists a value more than once.');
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
    const values = attribute.allowedValues?.map((allowed) => allowed.value) ?? [];
    if (isEnumerated && values.length === 0) {
      fail('allowedValues', 'An enumerated attribute lists at least one allowed value.');
    }
    if (!isEnumerated && attribute.allowedValues !== undefined) {
      fail('allowedValues', 'Only an enumerated attribute has allowed values.');
    }
    if (new Set(values).size !== values.length) {
      fail('allowedValues', 'Allowed values lists a value more than once.');
    }
  });

const itemClassSchema = z.object({
  code: packCodeSchema,
  messageKey: messageKeySchema,
  requiredAttributes: z
    .array(packCodeSchema)
    .refine((codes) => new Set(codes).size === codes.length, {
      message: 'Required attributes lists a code more than once.',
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
