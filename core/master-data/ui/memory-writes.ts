import {
  attributeValueSchema,
  type AttributeInput,
  type AttributeValue,
  type ItemDefinitions,
} from '@loomtiq/contracts';
import { WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { attributeField } from './attribute-draft';

/** The stored values after a save: a sent value replaces the stored one, and null removes it. */
export function withSent(
  stored: readonly AttributeValue[],
  sent: readonly AttributeInput[],
  { definitions, from }: { definitions: ItemDefinitions; from: AttributeValue['from'] },
): AttributeValue[] {
  const kept = stored.filter(({ code }) => !sent.some((input) => input.code === code));
  const added = sent.flatMap(({ code, value, unit }) => {
    const valueType = definitions.attributes.find((known) => known.code === code)?.valueType;
    return value === null
      ? []
      : [attributeValueSchema.parse({ code, from, valueType, value, unit })];
  });
  return [...kept, ...added];
}

export function lateSave(stored: { version: number; updatedAt: string }): WriteFailureBody {
  return {
    code: WriteErrorCode.conflict,
    message: 'Someone else saved this record first.',
    conflict: {
      version: stored.version,
      changedBy: { type: 'user', displayName: 'Sample user' },
      changedAt: stored.updatedAt,
      server: stored,
    },
  };
}

export function missingRefusal(
  itemClass: string | null,
  missing: readonly string[],
): WriteFailureBody {
  return {
    code: WriteErrorCode.invalid,
    message: 'The request is not valid.',
    fields: missing.map((code) => ({
      field: attributeField(code),
      message: `Class "${String(itemClass)}" requires attribute "${code}".`,
    })),
  };
}
