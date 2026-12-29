import { useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { ConfirmDialog, InlineAlert, LockedFields, Stack } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ProductionWriteResult } from './production-api';
import { refusalWords } from './refusal-words';
import { useProductionCommand } from './use-production-command';

/** What a person fills in before the command is sent. */
interface DialogFields {
  inputs: ReactNode;
  isFilled: boolean;
  /** Says what to correct when the contract does not accept what was typed. Absent when nothing is typed freely. */
  invalidKey?: MessageKey;
}

export interface CommandDialogProps<Command, Result> {
  titleKey: MessageKey;
  titleVars?: Record<string, string | number>;
  bodyKey: MessageKey;
  bodyVars?: Record<string, string | number>;
  confirmKey: MessageKey;
  cancelKey: MessageKey;
  isDanger?: boolean;
  schema: z.ZodType<Command>;
  send: (command: Command) => Promise<ProductionWriteResult<Result>>;
  /** The command without its id. */
  body: object;
  /** Absent when there is only something to confirm. */
  fields?: DialogFields;
  /** The record changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks before one command is sent. A refusal stays in the dialog, in words. */
export function CommandDialog<Command extends object, Result>(
  props: CommandDialogProps<Command, Result>,
) {
  const { titleKey, titleVars, bodyKey, bodyVars, confirmKey, cancelKey, isDanger = false } = props;
  const { schema, send, body, fields, onChanged, onClose } = props;
  const t = useMessages();
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isBusy, isLocked } = useProductionCommand({
    schema,
    send,
    onDone: onChanged,
    onInvalid: (error) => {
      if (fields?.invalidKey === undefined) {
        // The body comes from a record the server sent and from fixed lists, so this is a fault of the screen.
        throw new Error(`${titleKey} makes no command: ${error.message}`);
      }
      setFailure(t(fields.invalidKey));
    },
    onRefused: (refused) => {
      setFailure(refusalWords(refused, t));
    },
    onNotJudged: setFailure,
  });
  return (
    <ConfirmDialog
      open
      titleKey={titleKey}
      titleVars={titleVars}
      body={t(bodyKey, bodyVars)}
      confirmKey={confirmKey}
      cancelKey={cancelKey}
      danger={isDanger}
      confirmDisabled={fields !== undefined && !fields.isFilled}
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
        // After a failure the record may no longer be as the page shows it.
        if (failure === null) {
          onClose();
        } else {
          onChanged();
        }
      }}
    >
      <Stack>
        {failure === null ? null : <InlineAlert tone="error" title={failure} />}
        {fields === undefined ? null : (
          <LockedFields isLocked={isLocked}>{fields.inputs}</LockedFields>
        )}
      </Stack>
    </ConfirmDialog>
  );
}
