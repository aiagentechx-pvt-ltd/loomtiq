import type { AttributeInput } from '@loomtiq/contracts';
import type { FieldError } from '@loomtiq/write';
import type { ItemAttributeDefinition } from '../../index';
import { UNIT_OK } from './helpers';

export const newItem = { code: 'ITEM-1', name: 'Item one', baseUnitId: UNIT_OK, baseDecimals: 0 };

/** A text attribute of an item, unless the changes say otherwise. */
export function definition(
  changes: Partial<ItemAttributeDefinition> & { code: string },
): ItemAttributeDefinition {
  return {
    messageKey: `pack.sample.${changes.code}`,
    appliesTo: ['item'],
    valueType: 'text',
    ...changes,
  };
}

export function sent(code: string, value: AttributeInput['value'], unit: string | null = null) {
  return { code, value, unit };
}

/** The refused fields of a save that must fail validation. */
export async function refusedFields(save: Promise<unknown>): Promise<readonly FieldError[]> {
  const refusal: { code?: string; fields?: readonly FieldError[] } = await save.then(
    () => ({}),
    (error: unknown) => Object(error),
  );
  expect(refusal.code).toBe('WRITE-001');
  return refusal.fields ?? [];
}
