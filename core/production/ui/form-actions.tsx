import { useState } from 'react';
import { ActionBar, Button, DisabledReason, UnsavedChangesGuard } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

export interface FormActionsProps {
  saveKey: MessageKey;
  /** Names what is being written, in the question about unsaved changes. */
  record: string;
  /** A figure that is worth seeing beside the buttons, such as a running sum. */
  status?: string;
  /** Why it cannot be saved yet. */
  blockedReason?: string;
  /** Whether something was typed that Cancel would throw away. */
  isChanged: boolean;
  isBusy: boolean;
  /** Whether the last save has no known result yet: leaving would lose its command. */
  isLocked: boolean;
  onSave: () => void;
  onLeave: () => void;
}

/** Cancel and Save of a form. Save is turned off with the reason while it cannot be done. */
export function FormActions(props: FormActionsProps) {
  const { saveKey, record, status, blockedReason, isChanged, isBusy, isLocked } = props;
  const { onSave, onLeave } = props;
  const t = useMessages();
  const [isAsked, setIsAsked] = useState(false);
  return (
    <>
      <ActionBar start={status === undefined ? null : <p role="status">{status}</p>}>
        <Button
          disabled={isLocked}
          onClick={() => {
            if (isChanged) {
              setIsAsked(true);
            } else {
              onLeave();
            }
          }}
        >
          {t('form.cancel')}
        </Button>
        {blockedReason === undefined ? (
          <Button primary busy={isBusy} onClick={onSave}>
            {t(saveKey)}
          </Button>
        ) : (
          <DisabledReason primary reason={blockedReason}>
            {t(saveKey)}
          </DisabledReason>
        )}
      </ActionBar>
      <UnsavedChangesGuard
        open={isAsked}
        record={record}
        onStay={() => {
          setIsAsked(false);
        }}
        onDiscard={onLeave}
        onSave={() => {
          setIsAsked(false);
          onSave();
        }}
      />
    </>
  );
}
