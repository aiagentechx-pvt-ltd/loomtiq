import { useEffect, useState } from 'react';
import {
  startInspectionSchema,
  type InspectionStandard,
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
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type { QualityInspectionApi } from './quality-inspection-api';

export interface StartInspectionDialogProps {
  api: Pick<QualityInspectionApi, 'setup' | 'startInspection'>;
  row: WorklistRow;
  onClose: () => void;
  /** Runs once the inspection is started, before the dialog closes. */
  onStarted: () => void;
}

type StandardsRead =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; standards: InspectionStandard[] };

/** Reads the standards once, as the dialog opens. */
function useStandards(api: StartInspectionDialogProps['api']): StandardsRead {
  const [read, setRead] = useState<StandardsRead>({ kind: 'loading' });
  useEffect(() => {
    let isCurrent = true;
    api.setup().then(
      (setup) => {
        if (isCurrent) {
          setRead({ kind: 'ready', standards: setup.standards });
        }
      },
      () => {
        if (isCurrent) {
          setRead({ kind: 'failed' });
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [api]);
  return read;
}

/** Sends one start. The command id is made once per intent and reused on a retry. */
function useStart({ api, row, onStarted }: StartInspectionDialogProps, standards: StandardsRead) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [chosenCode, setChosenCode] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<StartInspectionInput>();
  const available = standards.kind === 'ready' ? standards.standards : [];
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

/** The standards of the pack, the default preselected, to start the inspection of one request. */
export function StartInspectionDialog(props: StartInspectionDialogProps) {
  const t = useMessages();
  const standards = useStandards(props.api);
  const start = useStart(props, standards);

  return (
    <FormDialog
      open
      title={t('quality.start.title', { number: props.row.number })}
      confirmLabel={t('quality.start.confirm')}
      confirmDisabled={standards.kind !== 'ready' || start.standardCode === ''}
      busy={start.isBusy}
      onConfirm={() => void start.confirm()}
      onCancel={props.onClose}
    >
      {start.failure === null ? null : <InlineAlert tone="error" title={start.failure} />}
      {standards.kind === 'loading' ? <LoadingState /> : null}
      {standards.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('quality.start.error.load')} />
      ) : null}
      {standards.kind === 'ready' ? (
        <Select
          aria-label={t('quality.start.standard')}
          value={start.standardCode}
          disabled={start.isLocked}
          options={standards.standards.map((standard) => ({
            value: standard.code,
            label: standard.label,
          }))}
          onChange={start.setChosenCode}
        />
      ) : null}
    </FormDialog>
  );
}
