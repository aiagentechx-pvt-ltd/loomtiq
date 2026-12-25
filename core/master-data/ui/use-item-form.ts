import { useState } from 'react';
import type { AttributeInput, ItemData, ItemDefinitions, ItemDetail } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import type { ConflictBody, WriteFailureBody } from '@loomtiq/write/envelope';
import type { ItemApi } from './item-api';
import {
  attributeField,
  changedAttributes,
  draftOfItem,
  itemAttributes,
  newItemDraft,
  takeField,
  type ItemDraft,
} from './item-draft';
import { itemFormErrors, noErrors, withoutFieldError, type ItemFormErrors } from './item-refusal';
import { sendItem } from './send-item';

const CORE_FIELDS = ['code', 'name', 'baseUnitId', 'baseDecimals', 'roundMode', 'itemClass'];

/** What the server holds, as far as this form knows. */
interface SavedItem {
  /** Null until a new item is saved. */
  readonly item: ItemData | null;
  readonly draft: ItemDraft;
}

/** Someone else saved the item first. The form then shows their version. */
export interface ItemConflict extends Pick<ConflictBody, 'changedBy' | 'changedAt'> {
  /** What this form had loaded. */
  readonly loaded: ItemDraft;
  readonly latest: ItemDraft;
  /** What the user had entered. */
  readonly yours: ItemDraft;
}

export function useItemForm(
  api: ItemApi,
  { definitions, item }: { definitions: ItemDefinitions; item: ItemDetail | null },
) {
  const [saved, setSaved] = useState<SavedItem>(() => ({
    item,
    draft: item ? draftOfItem(item, definitions) : newItemDraft(definitions),
  }));
  const { setDraft, setErrors, ...entry } = useItemDraft(saved.draft);
  const { draft } = entry;
  const [conflict, setConflict] = useState<ItemConflict | null>(null);
  const [saving, setSaving] = useState(false);

  /** The saved item, or null when it was not saved; the form then says why. */
  async function save(): Promise<ItemData | null> {
    if (saving) {
      return null;
    }
    setSaving(true);
    try {
      const attributes = changedAttributes(definitions, { draft, saved: saved.draft });
      const result = await sendItem(api, draft, { existing: saved.item, attributes });
      if (!result.ok) {
        await showRefusal(result.failure, attributes);
        return null;
      }
      setSaved({ item: result.item, draft });
      setErrors(noErrors);
      setConflict(null);
      return result.item;
    } catch {
      setErrors({ byField: {}, others: [translate('item.form.notAnswered')] });
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function showRefusal(failure: WriteFailureBody, sent: readonly AttributeInput[]) {
    const latest = failure.conflict && saved.item ? await readLatest(api, saved.item.id) : null;
    if (failure.conflict && latest) {
      const { changedBy, changedAt } = failure.conflict;
      const latestDraft = draftOfItem(latest, definitions);
      setConflict({ changedBy, changedAt, loaded: saved.draft, latest: latestDraft, yours: draft });
      setSaved({ item: latest, draft: latestDraft });
      setDraft(latestDraft);
      setErrors(noErrors);
      return;
    }
    setErrors(errorsOf(failure, definitions, sent));
  }

  return {
    ...entry,
    item: saved.item,
    conflict,
    saving,
    dirty: conflict !== null || JSON.stringify(draft) !== JSON.stringify(saved.draft),
    save,
  };
}

function errorsOf(
  { message, fields = [] }: WriteFailureBody,
  definitions: ItemDefinitions,
  sent: readonly AttributeInput[],
): ItemFormErrors {
  if (fields.length === 0) {
    return { byField: {}, others: [message] };
  }
  const attributeFields = itemAttributes(definitions).map(({ code }) => attributeField(code));
  return itemFormErrors(fields, { sent, shownFields: [...CORE_FIELDS, ...attributeFields] });
}

/** What the user has entered, and what is wrong with it. */
function useItemDraft(start: ItemDraft) {
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<ItemFormErrors>(noErrors);

  function change(field: string, next: Partial<ItemDraft>) {
    setDraft((current) => ({ ...current, ...next }));
    // Another class requires other attributes, so what was missing no longer holds.
    setErrors((current) => (field === 'itemClass' ? noErrors : withoutFieldError(current, field)));
  }

  function changeAttribute(code: string, text: string) {
    setDraft((current) => ({ ...current, attributes: { ...current.attributes, [code]: text } }));
    setErrors((current) => withoutFieldError(current, attributeField(code)));
  }

  /** Puts what the user had entered in these fields back into the form. */
  function reapply(yours: ItemDraft, fields: readonly string[]) {
    setDraft((current) => fields.reduce((next, field) => takeField(next, yours, field), current));
  }

  return { draft, setDraft, errors, setErrors, change, changeAttribute, reapply };
}

/** The refusal of a late save carries the item without its attributes, so it is read again. */
async function readLatest(api: ItemApi, itemId: string): Promise<ItemDetail | null> {
  try {
    return await api.get(itemId);
  } catch {
    // The form then keeps the user's text and shows the refusal's own message.
    return null;
  }
}
