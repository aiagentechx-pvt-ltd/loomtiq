import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BigReadout,
  DataText,
  FieldButton,
  FieldCard,
  LabelValueGrid,
  MessageText,
  StepList,
  useMobileUi,
  type Step,
} from '@loomtiq/mobile-ui';
import type { ScreenProps } from '../navigation/routes';
import { FieldScanDock } from '../scan/scan-handling';
import { DoneCard, LooseLines, PutawayFrame } from './putaway-frame';
import { wordsNotice, type Notice } from './putaway-notices';
import type { BusinessDateLoad } from './putaway-queue';
import {
  currentStep,
  stepStates,
  type HandlingUnitRow,
  type PutawayProgress,
} from './putaway-steps';
import { takeDetail } from './take-detail';
import { useUnitPutaway, type UnansweredSends } from './use-unit-putaway';

const NO_VALUE = '—';

function binCode(progress: PutawayProgress): string | undefined {
  return progress.bin?.path.split('/').pop();
}

function stepList(unit: HandlingUnitRow, progress: PutawayProgress): Step[] {
  const states = stepStates(progress);
  const bin = binCode(progress);
  const unitCode = unit.handlingUnit.code;
  return [
    states.scanUnit === 'done'
      ? { labelKey: 'floor.putaway.scanned', labelValues: { code: unitCode }, state: 'done' }
      : {
          labelKey: 'floor.putaway.scanUnit',
          labelValues: { code: unitCode },
          state: states.scanUnit,
        },
    bin === undefined
      ? { labelKey: 'floor.putaway.scanBinHint', state: states.scanBin }
      : { labelKey: 'floor.putaway.scanned', labelValues: { code: bin }, state: states.scanBin },
    { labelKey: 'floor.putaway.confirmDrop', state: states.confirm },
  ];
}

/** The "Put it in" card waits for a put-away rule: muted until a bin is scanned, then it shows that bin. */
function PutInCard({ bin }: { bin: string | undefined }) {
  return (
    <FieldCard tone={bin === undefined ? 'plain' : 'accent'} labelKey="floor.putaway.putIn">
      <BigReadout text={bin ?? NO_VALUE} size="large" />
      <LabelValueGrid
        items={[
          { labelKey: 'floor.putaway.aisleRack', text: NO_VALUE },
          { labelKey: 'floor.putaway.levelSlot', text: NO_VALUE },
        ]}
      />
      <MessageText messageKey="floor.putaway.off.noRule" variant="support" />
    </FieldCard>
  );
}

function NoticeCard({ notice }: { notice: Notice }) {
  return (
    <FieldCard tone="error">
      {notice.kind === 'words' ? (
        <MessageText messageKey={notice.key} values={notice.values} />
      ) : (
        <DataText text={notice.message} />
      )}
    </FieldCard>
  );
}

interface ConfirmState {
  connection: Reachability;
  sending: boolean;
  /** An earlier send of this put-away has no answer yet: it is sent again as it was, with its own date. */
  resend: boolean;
  businessDate: BusinessDateLoad;
}

const DATE_REASONS: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
  loading: 'floor.putaway.off.dateLoading',
  failed: 'floor.putaway.off.dateFailed',
  none: 'floor.putaway.off.noBranchDate',
  date: undefined,
};

/** Why Confirm is off, or nothing when it may be pressed. */
function confirmOffReason({
  connection,
  sending,
  resend,
  businessDate,
}: ConfirmState): MessageKey | undefined {
  if (sending) return 'floor.putaway.off.sending';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  return resend ? undefined : DATE_REASONS[businessDate.kind];
}

interface UnitPutawayProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  unit: HandlingUnitRow;
  position: number;
  total: number;
  looseLines: number;
  lastPutAway: string | undefined;
  businessDate: BusinessDateLoad;
  unanswered: UnansweredSends;
  onPutAway: (code: string) => void;
  onSkip: () => void;
  onRetryDate: () => void;
}

/** One put-away: scan the unit, scan the bin, confirm. It is keyed by the unit, so a new unit starts clean. */
export function UnitPutaway(props: UnitPutawayProps) {
  const { unit, position, total, connection, businessDate } = props;
  const { t } = useMobileUi();
  const { progress, notice, setNotice, lastCode, handleScan, confirm, sending } =
    useUnitPutaway(props);
  const resend = props.unanswered.has(unit.handlingUnit.id);
  const step = currentStep(progress);
  return (
    <PutawayFrame
      back={props.back}
      connection={connection}
      device={props.device}
      place={{ position, total }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey={
            step === 'scanUnit' ? 'floor.putaway.scanUnitHint' : 'floor.putaway.scanBinHint'
          }
          onCameraRefused={() => setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <DoneCard code={props.lastPutAway} />
      <FieldCard labelKey="floor.putaway.take">
        <BigReadout text={unit.handlingUnit.code} />
        <DataText text={takeDetail(unit, t)} />
      </FieldCard>
      <PutInCard bin={binCode(progress)} />
      <FieldCard>
        <StepList steps={stepList(unit, progress)} />
      </FieldCard>
      {notice !== undefined && <NoticeCard notice={notice} />}
      {step === 'confirm' && (
        <FieldButton
          labelKey="floor.putaway.confirmDrop"
          tone="primary"
          onPress={() => void confirm()}
          offReasonKey={confirmOffReason({ connection, sending, resend, businessDate })}
        />
      )}
      {step === 'confirm' && businessDate.kind === 'failed' && !resend && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={props.onRetryDate} />
      )}
      <FieldButton
        labelKey="floor.putaway.skip"
        onPress={props.onSkip}
        offReasonKey={sending ? 'floor.putaway.off.sending' : undefined}
      />
      <FieldButton labelKey="floor.putaway.binFull" offReasonKey="floor.putaway.off.noRule" />
      <LooseLines count={props.looseLines} />
    </PutawayFrame>
  );
}
