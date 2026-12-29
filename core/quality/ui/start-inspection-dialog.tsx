import { useCallback, useState } from 'react';
import {
  startInspectionSchema,
  type StartInspectionInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  FormDialog,
  InlineAlert,
  LoadingState,
  Select,
  useHeldCommand,
  useIntentCommandId,
  useLoaded,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import { furtherRound, standardsToStart, type StartStandard } from './follow-up-standard';
import type { QualityInspectionApi } from './quality-inspection-api';

export interface StartInspectionDialogProps {
  api: Pick<QualityInspectionApi, 'setup' | 'run' | 'startInspection'>;
  row: WorklistRow;
  onClose: () => void;
  /** Runs once the inspection is started, before the dialog closes. */
  onStarted: () => void;
}

type StandardsRead = ReturnType<typeof useLoaded<readonly StartStandard[]>>;

/** Sends one start. The command id is made once per intent and reused on a retry. */
function useStart({ api, row, onStarted }: StartInspectionDialogProps, standards: StandardsRead) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [chosenCode, setChosenCode] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<StartInspectionInput>();
  const available = standards.kind === 'ready' ? standards.value : [];
  const standardCode =
    chosenCode ?? (available.find((standard) => standard.isDefault) ?? available[0])?.code ?? '';

  function newCommand(): StartInspectionInput | undefined {
    return startInspectionSchema.safeParse({
      commandId: ids.commandIdFor(`${row.requestId}:${String(row.version)}:${standardCode}`),
      businessDate: branchPlainDate(new Date(), timeZone),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      standardCode,
    }).data;
  }

  async function confirm() {
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('quality.start.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.startInspection(sent));
      if (!outcome.ok) {
        setFailure(refusalSentence(outcome.failure));
        return;
      }
      ids.finish();
      onStarted();
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    standardCode,
    setChosenCode,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
  };
}

interface StandardFieldProps {
  standards: readonly StartStandard[];
  start: ReturnType<typeof useStart>;
  isFurtherRound: boolean;
}

/** The standard of the earlier round as text, or the choice of the pack's standards. */
function StandardField({ standards, start, isFurtherRound }: StandardFieldProps) {
  const t = useMessages();
  if (isFurtherRound) {
    return <p>{t('quality.worklist.round.standard', { label: standards[0]?.label ?? '' })}</p>;
  }
  return (
    <Select
      aria-label={t('quality.start.standard')}
      value={start.standardCode}
      disabled={start.isLocked}
      options={standards.map(({ code, label }) => ({ value: code, label }))}
      onChange={start.setChosenCode}
    />
  );
}

/** The standard to start the inspection of one request with, the pack's default preselected. */
export function StartInspectionDialog(props: StartInspectionDialogProps) {
  const t = useMessages();
  const { api, row } = props;
  const standards = useLoaded(useCallback(() => standardsToStart(api, row), [api, row]));
  const start = useStart(props, standards);
  const isFurtherRound = furtherRound(row) !== null;

  return (
    <FormDialog
      open
      title={t('quality.start.title', { number: row.number })}
      confirmLabel={t('quality.start.confirm')}
      confirmDisabled={standards.kind !== 'ready' || start.standardCode === ''}
      busy={start.isBusy}
      onConfirm={() => void start.confirm()}
      onCancel={props.onClose}
    >
      {start.failure === null ? null : <InlineAlert tone="error" title={start.failure} />}
      {standards.kind === 'loading' ? <LoadingState /> : null}
      {standards.kind === 'failed' ? (
        <InlineAlert
          tone="error"
          title={t(
            isFurtherRound ? 'quality.worklist.round.standardError' : 'quality.start.error.load',
          )}
        />
      ) : null}
      {standards.kind === 'ready' ? (
        <StandardField standards={standards.value} start={start} isFurtherRound={isFurtherRound} />
      ) : null}
    </FormDialog>
  );
}
