import { useEffect, useRef } from 'react';
import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** A cancel the server refused because the dispatch is no longer ready. */
export interface RefusedCancel {
  number: string;
  words: string;
}

export interface RefusedCancelAlertProps {
  /** Null while no cancel was refused. */
  refused: RefusedCancel | null;
  onDismiss: () => void;
}

/** Why a cancel did not go through. It takes the focus, because the button behind the dialog is gone. */
export function RefusedCancelAlert({ refused, onDismiss }: RefusedCancelAlertProps) {
  const t = useMessages();
  const alertBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alertBox.current?.focus();
  }, [refused]);
  if (refused === null) {
    return null;
  }
  return (
    <div ref={alertBox} tabIndex={-1}>
      <InlineAlert
        tone="error"
        title={refused.words}
        description={t('shipping.cancel.refusedNumber', { number: refused.number })}
        onDismiss={onDismiss}
      />
    </div>
  );
}
