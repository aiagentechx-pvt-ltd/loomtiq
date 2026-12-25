import type { AttributeInput } from '@loomtiq/contracts';
import type { FieldError } from '@loomtiq/write/envelope';
import { attributeField, isAttributeField } from './item-draft';

/** Why a save was refused: messages under their fields, and the others above the form. */
export interface ItemFormErrors {
  readonly byField: Readonly<Record<string, string>>;
  readonly others: readonly string[];
}

export const noErrors: ItemFormErrors = { byField: {}, others: [] };

/** A sent value is named by its place in the list, a missing one by its code. */
const SENT_ATTRIBUTE = /^attributes\[(\d+)\]/;

/**
 * Puts each message at its field. The kit's `mapWriteFailure` does not know the place of a sent
 * attribute, and drops the messages of fields that are not shown.
 */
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
  return keepFieldErrors(errors, (name) => name !== field);
}

/** Another class requires other attributes, so what was wrong with them no longer holds. */
export function withoutClassErrors(errors: ItemFormErrors): ItemFormErrors {
  return keepFieldErrors(errors, (name) => name !== 'itemClass' && !isAttributeField(name));
}

function keepFieldErrors(
  errors: ItemFormErrors,
  isKept: (field: string) => boolean,
): ItemFormErrors {
  const byField = Object.entries(errors.byField).filter(([name]) => isKept(name));
  return { ...errors, byField: Object.fromEntries(byField) };
}
