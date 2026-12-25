import { useState } from 'react';
import type { AttributeInput } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import {
  CommandNotJudgedError,
  type ConflictBody,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import { attributeField, changedAttributes, type AttributeDefinition } from './attribute-draft';
import type { FormField, RecordDraft } from './form-field';
import type { WriteResult } from './item-api';
import {
  noErrors,
  recordFormErrors,
  withoutClassErrors,
  withoutFieldError,
  type RecordFormErrors,
} from './record-refusal';

const HTTP_UNAUTHORIZED = 401;

/** What the server holds, as far as this form knows. */
export interface SavedRecord<Saved, Draft> {
  /** Null until a new record is saved. */
  readonly record: Saved | null;
  readonly draft: Draft;
}

/** Someone else saved the record first. The form then shows their version. */
export interface RecordConflict<Draft> extends Pick<ConflictBody, 'changedBy' | 'changedAt'> {
  /** What this form had loaded. */
  readonly loaded: Draft;
  readonly latest: Draft;
  /** What the user had entered. */
  readonly yours: Draft;
}

export interface RecordFormOptions<Saved, Draft> {
  start: SavedRecord<Saved, Draft>;
  fields: readonly FormField<Draft>[];
  attributes: readonly AttributeDefinition[];
  /** Creates the record, or updates `existing`. */
  send: (
    draft: Draft,
    change: { existing: Saved | null; attributes: readonly AttributeInput[] },
  ) => Promise<WriteResult<Saved>>;
  /** Null when it no longer exists. */
  readLatest: (record: Saved) => Promise<{ record: Saved; draft: Draft } | null>;
}

/** The state of an item or a variant form: the draft, what is wrong with it, and its save. */
export function useRecordForm<Saved, Draft extends RecordDraft>({
  start,
  fields,
  attributes,
  send,
  readLatest,
}: RecordFormOptions<Saved, Draft>) {
  const [saved, setSaved] = useState(start);
  const { setDraft, setErrors, ...entry } = useRecordDraft(start.draft, fields);
  const { draft } = entry;
  const [conflict, setConflict] = useState<RecordConflict<Draft> | null>(null);
  const [saving, setSaving] = useState(false);

  /** The saved record, or null when it was not saved; the form then says why. */
  async function save(): Promise<Saved | null> {
    setSaving(true);
    try {
      const sent = changedAttributes(attributes, {
        texts: draft.attributes,
        savedTexts: saved.draft.attributes,
      });
      const result = await send(draft, { existing: saved.record, attributes: sent });
      if (!result.ok) {
        await showRefusal(result.failure, sent);
        return null;
      }
      setSaved({ record: result.record, draft });
      setErrors(noErrors);
      setConflict(null);
      return result.record;
    } catch (error) {
      setErrors({ byField: {}, others: [unconfirmedWords(error)] });
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function showRefusal(failure: WriteFailureBody, sent: readonly AttributeInput[]) {
    const { record } = saved;
    // The refusal of a late save carries the record without its attributes, so it is read again.
    // When that fails, the form keeps the user's text and shows the refusal's own message.
    const latest = failure.conflict && record ? await readLatest(record).catch(() => null) : null;
    if (!failure.conflict || !latest) {
      setErrors(recordFormErrors(failure, { sent, fields }));
      return;
    }
    const { changedBy, changedAt } = failure.conflict;
    setConflict({ changedBy, changedAt, loaded: saved.draft, latest: latest.draft, yours: draft });
    setSaved(latest);
    setDraft(latest.draft);
    setErrors(noErrors);
  }

  return {
    ...entry,
    record: saved.record,
    conflict,
    saving,
    dirty: conflict !== null || JSON.stringify(draft) !== JSON.stringify(saved.draft),
    save,
  };
}

/** Why a save has no judgement: turned away before it was read, or no usable answer at all. */
function unconfirmedWords(error: unknown): string {
  if (!(error instanceof CommandNotJudgedError) || error.outcome !== 'notJudged') {
    return translate('item.form.notConfirmed');
  }
  return error.status === HTTP_UNAUTHORIZED
    ? translate('floor.receive.action.signedOut')
    : error.message;
}

/** What the user has entered, and what is wrong with it. */
function useRecordDraft<Draft extends RecordDraft>(
  start: Draft,
  fields: readonly FormField<Draft>[],
) {
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<RecordFormErrors>(noErrors);

  function change(field: keyof Draft & string, next: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...next }));
    setErrors((current) =>
      // Only an item has a class of its own.
      field === 'itemClass' ? withoutClassErrors(current) : withoutFieldError(current, field),
    );
  }

  function changeAttribute(code: string, text: string) {
    setDraft((current) => ({ ...current, attributes: { ...current.attributes, [code]: text } }));
    setErrors((current) => withoutFieldError(current, attributeField(code)));
  }

  /** Puts what the user had entered in these fields back into the form. */
  function reapply(yours: Draft, names: readonly string[]) {
    const chosen = fields.filter(({ name }) => names.includes(name));
    setDraft((current) => chosen.reduce((next, field) => field.put(next, yours), current));
  }

  return { draft, setDraft, errors, setErrors, change, changeAttribute, reapply };
}
