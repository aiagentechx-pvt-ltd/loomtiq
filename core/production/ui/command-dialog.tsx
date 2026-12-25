import { useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { ConfirmDialog, InlineAlert, LockedFields } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ProductionWriteResult } from './production-api';
import { refusalWords } from './refusal-words';
import { useProductionCommand } from './use-production-command';

export interface CommandDialogProps<Command, Result> {
  titleKey: MessageKey;
  titleVars?: Record<string, string | number>;
  bodyKey: MessageKey;
  confirmKey: MessageKey;
  cancelKey: MessageKey;
  isDanger?: boolean;
  /** Whether a field that must be filled in is still empty. */
  isIncomplete?: boolean;
  schema: z.ZodType<Command>;
  send: (command: Command) => Promise<ProductionWriteResult<Result>>;
  /** The command without its id. */
  body: object;
  /** Says what to correct when the contract does not accept what was typed. */
  invalidKey?: MessageKey;
  /** The record changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
  /** The fields of the dialog, if it asks for any. */
  children?: ReactNode;
}

/** Asks before one command is sent. A refusal stays in the dialog, in words. */
export function CommandDialog<Command extends object, Result>(
  props: CommandDialogProps<Command, Result>,
) {
  const { titleKey, titleVars, bodyKey, confirmKey, cancelKey, isDanger = false } = props;
  const { isIncomplete = false } = props;
  const { schema, send, body, invalidKey, onChanged, onClose, children } = props;
  const t = useMessages();
  const [failure, setFailure] = useState<string | null>(null);
  const [wasRefused, setWasRefused] = useState(false);
  const { run, isBusy, isLocked } = useProductionCommand({
    schema,
    send,
    onDone: onChanged,
    onInvalid: (error) => {
      if (invalidKey === undefined) {
        // The body comes from a record the server sent, so this is a fault of the screen.
        throw new Error(`${titleKey} makes no command: ${error.message}`);
      }
      setFailure(t(invalidKey));
    },
    onRefused: (refused) => {
      setWasRefused(true);
      setFailure(refusalWords(refused, t));
    },
    onNotJudged: setFailure,
  });
  return (
    <ConfirmDialog
      open
      titleKey={titleKey}
      titleVars={titleVars}
      body={t(bodyKey)}
      confirmKey={confirmKey}
      cancelKey={cancelKey}
      danger={isDanger}
      confirmDisabled={isIncomplete}
      busy={isBusy}
      onConfirm={() => {
        setFailure(null);
        void run(body);
      }}
      onCancel={() => {
        // Closing with an unknown result would let a reopened dialog make a new command id.
        if (isLocked) {
          return;
        }
        // A refusal may mean that the record is no longer as the page shows it.
        if (wasRefused) {
          onChanged();
        } else {
          onClose();
        }
      }}
    >
      <LockedFields isLocked={isLocked}>{children}</LockedFields>
      {failure === null ? null : <InlineAlert tone="error" title={failure} />}
    </ConfirmDialog>
  );
}
