import type { ReactNode } from 'react';
import { FormSection } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { AttributeDefinition } from './attribute-draft';
import { AttributeFields } from './attribute-fields';
import type { FormField, RecordDraft } from './form-field';
import { RecordConflictView } from './record-conflict';
import type { RecordFormErrors } from './record-refusal';
import type { useRecordForm } from './use-record-form';

export interface FormIntroProps<Draft> {
  errors: RecordFormErrors;
  fields: readonly FormField<Draft>[];
  readOnly: boolean;
}

/** Above the first field: why the save was refused, and what the marks mean. */
export function FormIntro<Draft>({ errors, fields, readOnly }: FormIntroProps<Draft>) {
  const t = useMessages();
  return (
    <>
      <ErrorSummary errors={errors} fields={fields} />
      <p className="lq-form-legend">{t('form.required.legend')}</p>
      {readOnly ? <p className="lq-form-legend">{t('form.readOnly')}</p> : null}
    </>
  );
}

function ErrorSummary<Draft>({
  errors: { byField, others },
  fields,
}: Pick<FormIntroProps<Draft>, 'errors' | 'fields'>) {
  const t = useMessages();
  const refused = fields.filter(({ name }) => byField[name]);
  return refused.length + others.length === 0 ? null : (
    <div className="lq-form-summary" role="alert">
      {refused.length === 0 ? null : <p>{t('form.validation.summary')}</p>}
      <ul>
        {[...new Set(others)].map((message) => (
          <li key={message}>{message}</li>
        ))}
        {refused.map(({ name, label }) => (
          <li key={name}>{`${label}: ${byField[name] ?? ''}`}</li>
        ))}
      </ul>
    </div>
  );
}

interface RecordFormState<Draft extends RecordDraft> {
  form: ReturnType<typeof useRecordForm<unknown, Draft>>;
}

export interface AttributeSectionProps<Draft extends RecordDraft> extends RecordFormState<Draft> {
  attributes: readonly AttributeDefinition[];
  required: readonly AttributeDefinition[];
  readOnly: boolean;
  noteKey?: MessageKey;
}

/** The attribute fields under their heading. Nothing when the pack gives this record none. */
export function AttributeSection<Draft extends RecordDraft>({
  form,
  attributes,
  required,
  readOnly,
  noteKey,
}: AttributeSectionProps<Draft>) {
  return attributes.length === 0 ? null : (
    <FormSection titleKey="item.attributes.title" noteKey={noteKey}>
      <AttributeFields
        definitions={attributes}
        texts={form.draft.attributes}
        requiredCodes={required.map(({ code }) => code)}
        errors={form.errors.byField}
        readOnly={readOnly}
        onChange={form.changeAttribute}
      />
    </FormSection>
  );
}

export interface ConflictOrFieldsProps<Draft extends RecordDraft> extends RecordFormState<Draft> {
  fields: readonly FormField<Draft>[];
  onSave: () => void;
  children: ReactNode;
}

/** The form's fields, with the user's own values beside them after a version conflict. */
export function ConflictOrFields<Draft extends RecordDraft>({
  form,
  fields,
  onSave,
  children,
}: ConflictOrFieldsProps<Draft>) {
  const { conflict } = form;
  return conflict === null ? (
    children
  ) : (
    <RecordConflictView
      fields={fields}
      conflict={conflict}
      onReapply={(names) => {
        form.reapply(conflict.yours, names);
      }}
      onSave={onSave}
    >
      {children}
    </RecordConflictView>
  );
}
