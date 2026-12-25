import {
  createItemSchema,
  updateItemSchema,
  type AttributeInput,
  type ItemData,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import { fieldsFromIssues, WriteErrorCode, type FieldError } from '@loomtiq/write/envelope';
import type { ItemApi, ItemWriteResult } from './item-api';
import type { ItemDraft } from './item-draft';

/** Creates the item, or updates `existing`. A draft that breaks the contract is refused unsent. */
export async function sendItem(
  api: ItemApi,
  draft: ItemDraft,
  { existing, attributes }: { existing: ItemData | null; attributes: readonly AttributeInput[] },
): Promise<ItemWriteResult> {
  const sent = attributes.length === 0 ? {} : { attributes };
  if (existing) {
    const { name, active, itemClass } = draft;
    const update = { name, active, itemClass, version: existing.version, ...sent };
    const checked = updateItemSchema.safeParse(update);
    return checked.success
      ? api.update(existing.id, checked.data)
      : refusedHere(fieldsFromIssues(checked.error.issues));
  }
  const { code, name, baseUnitId, baseDecimals, roundMode, itemClass } = draft;
  const item = { code, name, baseUnitId, baseDecimals, roundMode, itemClass, ...sent };
  const checked = createItemSchema.safeParse(item);
  if (checked.success) {
    return api.create(checked.data);
  }
  const empty = emptyFields(draft);
  const others = fieldsFromIssues(checked.error.issues).filter(
    ({ field }) => !empty.includes(field),
  );
  const message = translate('item.field.empty');
  return refusedHere([...empty.map((field) => ({ field, message })), ...others]);
}

/** The contract's own message for these two names a type and not what to do. */
function emptyFields({ baseUnitId, baseDecimals }: ItemDraft): string[] {
  return [
    ...(baseUnitId === '' ? ['baseUnitId'] : []),
    ...(baseDecimals === null ? ['baseDecimals'] : []),
  ];
}

function refusedHere(fields: FieldError[]): ItemWriteResult {
  const message = translate('form.validation.summary');
  return { ok: false, failure: { code: WriteErrorCode.invalid, message, fields } };
}
