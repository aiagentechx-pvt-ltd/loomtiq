import { Text } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BigReadout,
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
import {
  currentStep,
  stepStates,
  type HandlingUnitRow,
  type PutawayProgress,
} from './putaway-steps';
import { useUnitPutaway } from './use-unit-putaway';

const NO_VALUE = '—';

/** A value from the data, drawn in the chosen language's font. */
function DataText({ text }: { text: string }) {
  const { colours, fontFamily } = useMobileUi();
  return (
    <Text style={{ fontSize: 15, fontFamily: fontFamily('400'), color: colours.secondary }}>
      {text}
    </Text>
  );
}

/** The unit's count with its pack type, then its first item and lot. */
function takeDetail({ unitCount, handlingUnit, contents }: HandlingUnitRow): string {
  const [first] = contents;
  const parts = [`${unitCount} ${handlingUnit.typeKey}`];
  if (first !== undefined) {
    parts.push(`${first.item.code} ${first.item.name}`);
    if (first.lot !== null) parts.push(first.lot.code);
  }
  return parts.join(' · ');
}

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

/** The "Put it in" card is drawn with its labels and turned off until a put-away rule exists; a scanned bin shows in it. */
function PutInCard({ bin }: { bin: string | undefined }) {
  return (
    <FieldCard tone="accent" labelKey="floor.putaway.putIn">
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

function NoticeCard({ notice, onSkip }: { notice: Notice; onSkip: () => void }) {
  if (notice.kind === 'words') {
    return (
      <FieldCard tone="error">
        <MessageText messageKey={notice.key} values={notice.values} />
      </FieldCard>
    );
  }
  return (
    <FieldCard tone="error">
      <DataText text={notice.message} />
      <FieldButton labelKey="floor.putaway.skip" onPress={onSkip} />
    </FieldCard>
  );
}

/** Why Confirm is off, or nothing when it may be pressed: no network, or no branch date to post on. */
function confirmOffReason(
  connection: Reachability,
  businessDate: string | null | undefined,
): MessageKey | undefined {
  if (connection === 'offline') return 'floor.off.needsNetwork';
  return typeof businessDate === 'string' ? undefined : 'floor.putaway.off.noBranchDate';
}

interface UnitPutawayProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  unit: HandlingUnitRow;
  position: number;
  total: number;
  looseLines: number;
  lastPutAway: string | undefined;
  businessDate: string | null | undefined;
  onPutAway: (code: string) => void;
  onSkip: () => void;
}

/** One put-away: scan the unit, scan the bin, confirm. It is keyed by the unit, so a new unit starts clean. */
export function UnitPutaway(props: UnitPutawayProps) {
  const { unit, position, total, connection, businessDate } = props;
  const { progress, notice, setNotice, lastCode, handleScan, confirm } = useUnitPutaway(props);
  return (
    <PutawayFrame
      back={props.back}
      connection={connection}
      device={props.device}
      titleValues={{ position, total }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.lookup.hint"
          onCameraRefused={() => setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <DoneCard code={props.lastPutAway} />
      <FieldCard labelKey="floor.putaway.take">
        <BigReadout text={unit.handlingUnit.code} />
        <DataText text={takeDetail(unit)} />
      </FieldCard>
      <PutInCard bin={binCode(progress)} />
      <FieldCard>
        <StepList steps={stepList(unit, progress)} />
      </FieldCard>
      {notice !== undefined && <NoticeCard notice={notice} onSkip={props.onSkip} />}
      {currentStep(progress) === 'confirm' && (
        <FieldButton
          labelKey="floor.putaway.confirmDrop"
          tone="primary"
          onPress={() => void confirm()}
          offReasonKey={confirmOffReason(connection, businessDate)}
        />
      )}
      <FieldButton labelKey="floor.putaway.binFull" offReasonKey="floor.putaway.off.noRule" />
      <LooseLines count={props.looseLines} />
    </PutawayFrame>
  );
}
