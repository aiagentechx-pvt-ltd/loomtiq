import type { AttributeInput } from '@loomtiq/contracts';
import type { FieldError } from '@loomtiq/write/envelope';
import { attributeField } from './item-draft';

/** Why a save was refused: messages under their fields, and the others above the form. */
export interface ItemFormErrors {
  readonly byField: Readonly<Record<string, string>>;
  readonly others: readonly string[];
}

export const noErrors: ItemFormErrors = { byField: {}, others: [] };

/** A sent value is named by its place in the list, a missing one by its code. */
const SENT_ATTRIBUTE = /^attributes\[(\d+)\]/;

/** Puts each message at its field. `shownFields` are the fields the form has. */
export function itemFormErrors(
  refusals: readonly FieldError[],
  { sent, shownFields }: { sent: readonly AttributeInput[]; shownFields: readonly string[] },
): ItemFormErrors {
  const byField: Record<string, string> = {};
  const others: string[] = [];
  for (const { field, message } of refusals) {
    const name = fieldNameOf(field, sent);
    if (!shownFields.includes(name)) {
      others.push(message);
    } else {
      byField[name] = byField[name] ? `${byField[name]} ${message}` : message;
    }
  }
  return { byField, others };
}

function fieldNameOf(field: string, sent: readonly AttributeInput[]): string {
  const place = SENT_ATTRIBUTE.exec(field)?.[1];
  const attribute = place === undefined ? undefined : sent[Number(place)];
  return attribute ? attributeField(attribute.code) : field;
}

export function withoutFieldError(errors: ItemFormErrors, field: string): ItemFormErrors {
  const byField = Object.entries(errors.byField).filter(([name]) => name !== field);
  return { ...errors, byField: Object.fromEntries(byField) };
}
