import { useState } from 'react';
import {
  removeSampleUnitSchema,
  type InspectionRun,
  type InspectionSetup,
  type InspectionUnitView,
  type RemoveSampleUnitResult,
} from '@loomtiq/contracts';
import {
  Button,
  DisabledReason,
  FormDialog,
  InlineAlert,
  LookupSelect,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { QualityInspectionApi, RemovalOutcome } from './quality-inspection-api';
import { removalRefusal } from './sample-removal';
import { useSend } from './use-characteristic-commands';

interface TakeOutUnitDialogProps {
  isOpen: boolean;
  api: QualityInspectionApi;
  run: InspectionRun;
  unit: InspectionUnitView;
  /** The pack's reasons for taking a unit out. */
  reasons: InspectionSetup['unitRemovalReasons'];
  /** `mayHaveChanged` when a command was sent, whatever came back. */
  onClose: (mayHaveChanged: boolean) => void;
}

interface ReplacementLineProps {
  run: InspectionRun;
  replacementUnitId: string | null;
}

function ReplacementLine({ run, replacementUnitId }: ReplacementLineProps) {
  const t = useMessages();
  const joined = run.units.find((unit) => unit.inspectionUnitId === replacementUnitId);
  const unitLabel = run.standard.unitLabel.toLowerCase();
  return (
    <p>
      {joined === undefined
        ? t('quality.sample.takeOut.noReplacement', { unitLabel })
        : t('quality.sample.takeOut.replacement', { replacement: joined.label })}
    </p>
  );
}

/** The run is read again when the dialog closes: before that, the unit it is about would leave the screen. */
const skipRefresh = () => Promise.resolve();

/** Asks why a unit is taken out, then names the unit that joined in its place. A refusal shows here and the dialog stays open. */
function TakeOutUnitDialog({ isOpen, api, run, unit, reasons, onClose }: TakeOutUnitDialogProps) {
  const t = useMessages();
  const ids = useIntentCommandId();
  const { perform, isBusy } = useSend(skipRefresh);
  const [reasonCode, setReasonCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [removal, setRemoval] = useState<RemoveSampleUnitResult | null>(null);
  const { inspectionUnitId, label } = unit;
  const title = t('quality.sample.takeOut.title', { label });

  async function confirm() {
    const refusal = await perform(ids, () => {
      const command = removeSampleUnitSchema.safeParse({
        commandId: ids.commandIdFor(`takeOut:${inspectionUnitId}:${reasonCode}`),
        inspectionUnitId,
        reasonCode,
      }).data;
      return command && api.removeSampleUnit(command).then(keepResult);
    });
    setProblem(refusal?.sentence ?? null);
  }

  /** Until the answer comes the dialog stays: closed, it would tell nobody that the unit was taken out. */
  function cancel() {
    if (!isBusy) onClose(problem !== null);
  }

  function keepResult(outcome: RemovalOutcome) {
    if (outcome.ok) setRemoval(outcome.result);
    return outcome;
  }

  if (removal !== null) {
    return (
      <FormDialog open={isOpen} title={title} onCancel={() => onClose(true)}>
        <InlineAlert tone="success" title={t('quality.sample.takeOut.done', { label })} />
        <ReplacementLine run={run} replacementUnitId={removal.replacementUnitId} />
      </FormDialog>
    );
  }
  return (
    <FormDialog
      open={isOpen}
      title={title}
      confirmLabel={t('quality.sample.takeOut')}
      confirmDisabled={reasonCode === ''}
      busy={isBusy}
      onConfirm={() => void confirm()}
      onCancel={cancel}
    >
      {problem === null ? null : <InlineAlert tone="error" title={problem} />}
      <LookupSelect
        labelKey="quality.sample.takeOut.reason"
        name="reasonCode"
        value={reasonCode}
        options={reasons.map((reason) => ({ value: reason.code, label: reason.label }))}
        required
        onChange={setReasonCode}
      />
    </FormDialog>
  );
}

export type TakeOutUnitButtonProps = Omit<TakeOutUnitDialogProps, 'isOpen' | 'onClose'> & {
  /** Another command is running. */
  disabled: boolean;
  /** Reads the run again after a unit was taken out. */
  refresh: () => Promise<void>;
};

/** Take out, for a unit in the sample. Turned off, with the server's words, for a unit that must stay. */
export function TakeOutUnitButton({ disabled, refresh, ...dialog }: TakeOutUnitButtonProps) {
  const t = useMessages();
  const [isOpen, setIsOpen] = useState(false);
  const [openedCount, setOpenedCount] = useState(0);
  const { run, unit, reasons } = dialog;
  if (unit.sampleOrigin === null) return null;
  const words = t('quality.sample.takeOut');
  const refusal = removalRefusal(unit);
  if (refusal !== null) {
    return <DisabledReason reason={refusal.message}>{words}</DisabledReason>;
  }
  if (reasons.length === 0) {
    const unitLabel = run.standard.unitLabel.toLowerCase();
    return (
      <DisabledReason reason={t('quality.sample.takeOut.noReasons', { unitLabel })}>
        {words}
      </DisabledReason>
    );
  }

  function open() {
    setOpenedCount((count) => count + 1);
    setIsOpen(true);
  }

  function close(mayHaveChanged: boolean) {
    setIsOpen(false);
    if (mayHaveChanged) void refresh();
  }

  return (
    <>
      <Button disabled={disabled} onClick={open}>
        {words}
      </Button>
      {/* A closed dialog stays until the next opening, so the focus goes back to the button. */}
      {openedCount > 0 ? (
        <TakeOutUnitDialog key={openedCount} {...dialog} isOpen={isOpen} onClose={close} />
      ) : null}
    </>
  );
}
