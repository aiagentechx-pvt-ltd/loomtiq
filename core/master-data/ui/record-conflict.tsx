import type { ReactNode } from 'react';
import { diffConflict, SaveConflictView } from '@loomtiq/ui/form';
import type { FormField } from './form-field';
import type { RecordConflict } from './use-record-form';

export interface RecordConflictViewProps<Draft> {
  fields: readonly FormField<Draft>[];
  conflict: RecordConflict<Draft>;
  onReapply: (names: readonly string[]) => void;
  onSave: () => void;
  /** The form's fields, with the latest saved values. */
  children: ReactNode;
}

/** Someone else saved first: their values in the form, and the user's own beside them. */
export function RecordConflictView<Draft>({
  fields,
  conflict,
  onReapply,
  onSave,
  children,
}: RecordConflictViewProps<Draft>) {
  const wordsOf = (draft: Draft) =>
    Object.fromEntries(fields.map(({ name, words }) => [name, words(draft)]));
  const compared = diffConflict({
    loaded: wordsOf(conflict.loaded),
    draft: wordsOf(conflict.yours),
    server: wordsOf(conflict.latest),
    fields,
  });
  return (
    <SaveConflictView
      changedBy={conflict.changedBy.displayName}
      changedAt={conflict.changedAt}
      fields={compared}
      onReapply={(name) => {
        onReapply([name]);
      }}
      onReapplyAll={() => {
        onReapply(compared.filter(({ userEdited }) => userEdited).map(({ id }) => id));
      }}
      onSave={onSave}
    >
      {children}
    </SaveConflictView>
  );
}
