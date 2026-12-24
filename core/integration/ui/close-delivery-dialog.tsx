import { useState } from 'react';
import type { DeliveryRow } from '@loomtiq/contracts';
import { FormDialog, LockedFields, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  documentName,
  ignoreCommandOf,
  markPostedCommandOf,
  type CloseDraft,
  type CloseProblems,
} from './delivery-actions';
import { DeliveryProblem } from './delivery-problem';
import type { DeliveryCommands } from './use-delivery-commands';

/** The document to close, and how: without sending it, or because it was posted by hand. */
export interface ClosingDelivery {
  kind: 'ignore' | 'markPosted';
  delivery: DeliveryRow;
}

const dialogWords = {
  ignore: { titleKey: 'integration.runs.ignore.title', confirmKey: 'integration.runs.ignore' },
  markPosted: {
    titleKey: 'integration.runs.markPosted.title',
    confirmKey: 'integration.runs.markPosted',
  },
} as const;

interface CloseFieldsProps {
  draft: CloseDraft;
  problems: CloseProblems;
  onChange: (draft: CloseDraft) => void;
}

function IgnoreFields({ draft, problems, onChange }: CloseFieldsProps) {
  const t = useMessages();
  return (
    <TextField
      labelKey="integration.runs.ignore.reason"
      name="reason"
      required
      value={draft.reason}
      errorKey={problems.reason}
      hint={t('integration.runs.ignore.note')}
      onChange={(reason) => onChange({ ...draft, reason })}
    />
  );
}

function MarkPostedFields({ draft, problems, onChange }: CloseFieldsProps) {
  const t = useMessages();
  return (
    <>
      <TextField
        labelKey="integration.runs.markPosted.number"
        name="documentNumber"
        required
        value={draft.documentNumber}
        errorKey={problems.documentNumber}
        onChange={(documentNumber) => onChange({ ...draft, documentNumber })}
      />
      <TextField
        labelKey="integration.runs.markPosted.year"
        name="year"
        optional
        value={draft.year}
        errorKey={problems.year}
        hint={t('integration.runs.markPosted.yearHint')}
        onChange={(year) => onChange({ ...draft, year })}
      />
    </>
  );
}

export interface CloseDeliveryDialogProps {
  closing: ClosingDelivery;
  commands: DeliveryCommands;
  onCancel: () => void;
}

/** Asks for the reason, or for the number in the external system. The document then leaves the queue. */
export function CloseDeliveryDialog({ closing, commands, onCancel }: CloseDeliveryDialogProps) {
  const t = useMessages();
  const { kind, delivery } = closing;
  const words = dialogWords[kind];
  const [draft, setDraft] = useState<CloseDraft>({ reason: '', documentNumber: '', year: '' });
  const [problems, setProblems] = useState<CloseProblems>({});

  function confirm() {
    const made =
      kind === 'ignore'
        ? ignoreCommandOf(delivery, draft, t)
        : markPostedCommandOf(delivery, draft, t);
    if ('problems' in made) {
      setProblems(made.problems);
      return;
    }
    setProblems({});
    void commands.run(made.command);
  }

  return (
    <FormDialog
      open
      title={t(words.titleKey, { document: documentName(delivery, t) })}
      confirmLabel={t(words.confirmKey)}
      confirmDisabled={commands.sendAgain !== null}
      busy={commands.isBusy}
      onConfirm={confirm}
      onCancel={onCancel}
    >
      <DeliveryProblem commands={commands} />
      <LockedFields isLocked={commands.isLocked}>
        {kind === 'ignore' ? (
          <IgnoreFields draft={draft} problems={problems} onChange={setDraft} />
        ) : (
          <MarkPostedFields draft={draft} problems={problems} onChange={setDraft} />
        )}
      </LockedFields>
    </FormDialog>
  );
}
