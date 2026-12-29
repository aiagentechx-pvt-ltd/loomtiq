import { useEffect, useState } from 'react';
import {
  assignInspectionRequestSchema,
  type AssignInspectionRequestInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  FormDialog,
  InlineAlert,
  Select,
  useHeldCommand,
  useIntentCommandId,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { QualityReadApi } from './quality-read-api';
import { receiptRefusalWords } from './receipt-refusal-words';

export interface AssignRequestDialogProps {
  api: QualityReadApi;
  row: WorklistRow;
  onClose: () => void;
  /** Runs once the assignment is saved, before the dialog closes. */
  onAssigned: () => void;
  /** The request changed under the dialog: it was read again. */
  onConflict: () => void;
}

const STALE_VERSION = 'WRITE-003';

/** The people the request can be given to, loaded when the dialog opens. */
function useAssigneeChoices(api: QualityReadApi) {
  const [choices, setChoices] = useState<readonly SelectOption<string>[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.assignees().then(
      (list) => {
        if (!cancelled) {
          setChoices(list.people.map((person) => ({ value: person.id, label: person.name })));
        }
      },
      () => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  return { choices, loadFailed };
}

/** The version the server holds now, or null when the request cannot be read. */
async function latestVersion(api: QualityReadApi, requestId: string): Promise<number | null> {
  try {
    return (await api.request(requestId))?.version ?? null;
  } catch {
    // The assignment was refused either way, and the dialog says to start again from the card.
    return null;
  }
}

/** Sends one assignment. The command id is made once per intent and reused on a retry. */
function useAssign({ api, row, onAssigned, onConflict }: AssignRequestDialogProps) {
  const t = useMessages();
  const [assigneeId, setAssigneeId] = useState(row.assignee?.id ?? '');
  const [version, setVersion] = useState(row.version);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<AssignInspectionRequestInput>();

  function newCommand(): AssignInspectionRequestInput | undefined {
    return assignInspectionRequestSchema.safeParse({
      commandId: ids.commandIdFor(`${row.requestId}:${String(version)}:${assigneeId}`),
      requestId: row.requestId,
      expectedVersion: version,
      assigneeId: assigneeId === '' ? null : assigneeId,
    }).data;
  }

  async function confirm() {
    const command = held ?? newCommand();
    if (command === undefined || command.assigneeId === null) {
      setFailure(t('quality.assign.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.assign(sent));
      if (!outcome.ok) {
        if (outcome.failure.code === STALE_VERSION) {
          onConflict();
          const latest = await latestVersion(api, row.requestId);
          setVersion(latest ?? version);
          setFailure(
            t(latest === null ? 'quality.assign.conflictNotRead' : 'quality.assign.conflict'),
          );
          return;
        }
        setFailure(receiptRefusalWords(outcome.failure, t));
        return;
      }
      ids.finish();
      onAssigned();
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    assigneeId,
    setAssigneeId,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
  };
}

/** Gives the request to a person of the branch. */
export function AssignRequestDialog(props: AssignRequestDialogProps) {
  const t = useMessages();
  const { row, onClose } = props;
  const people = useAssigneeChoices(props.api);
  const assign = useAssign(props);

  return (
    <FormDialog
      open
      title={t('quality.assign.title', { number: row.number })}
      confirmLabel={t('quality.assign.confirm')}
      confirmDisabled={assign.assigneeId === ''}
      busy={assign.isBusy}
      onConfirm={() => void assign.confirm()}
      onCancel={onClose}
    >
      {people.loadFailed ? <InlineAlert tone="error" title={t('quality.error.load')} /> : null}
      {assign.failure === null ? null : <InlineAlert tone="error" title={assign.failure} />}
      <Select
        aria-label={t('quality.assign.person')}
        value={assign.assigneeId}
        disabled={assign.isLocked}
        options={[{ value: '', label: t('quality.assign.choose') }, ...people.choices]}
        onChange={assign.setAssigneeId}
      />
    </FormDialog>
  );
}
