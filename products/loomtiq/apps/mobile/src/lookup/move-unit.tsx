import type { HandlingUnitView } from '@loomtiq/contracts';
import {
  BigReadout,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MessageText,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { wordsNotice } from '../commands/send-failure';
import type { ScreenProps } from '../navigation/routes';
import { useBackPress } from '../navigation/use-back-press';
import { placeCode, type ScannedPlace } from '../putaway/putaway-steps';
import { FieldScanDock } from '../scan/scan-handling';
import { ConfirmChange, useStepDate } from './confirm-change';
import { useMoveUnit, type SentMove } from './use-move-unit';
import type { UnitStep } from './use-unit-step';

const NO_VALUE = '—';

const CONFIRM_WORDS = {
  confirm: 'floor.lookup.move.confirm',
  sending: 'floor.lookup.move.off.sending',
  noBranchDate: 'floor.lookup.move.off.noBranchDate',
} as const;

type MoveUnitProps = UnitStep<SentMove> & Pick<ScreenProps, 'connection' | 'device'>;

/** The unit, where it is and where it goes. */
function MoveCard({ unit, bin }: { unit: HandlingUnitView; bin: ScannedPlace | undefined }) {
  return (
    <FieldCard>
      <BigReadout text={unit.code} />
      <LabelValueGrid
        items={[
          { labelKey: 'floor.lookup.move.from', text: unit.location?.code ?? NO_VALUE },
          { labelKey: 'floor.lookup.move.to', text: bin === undefined ? NO_VALUE : placeCode(bin) },
        ]}
      />
      {unit.parent !== null && (
        <MessageText
          messageKey="floor.lookup.move.leavesParent"
          values={{ parent: unit.parent.code }}
        />
      )}
      {bin === undefined && <MessageText messageKey="floor.lookup.move.scanBin" />}
    </FieldCard>
  );
}

/** One move from the lookup: scan the bin, confirm. `back` returns to the unit's card. */
export function MoveUnit(props: MoveUnitProps) {
  const { unit, connection, device, unanswered } = props;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const date = useStepDate(connection);
  const { bin, notice, setNotice, lastCode, handleScan, confirm, sending, leave } = useMoveUnit({
    ...props,
    businessDate: date.businessDate,
  });
  useBackPress(leave);

  return (
    <FloorFrame
      titleKey="floor.lookup.moveToBin"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: leave }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.lookup.move.scanBin"
          onCameraRefused={() => setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <MoveCard unit={unit} bin={bin} />
      {notice !== undefined && <NoticeCard notice={notice} />}
      {bin !== undefined && (
        <ConfirmChange
          words={CONFIRM_WORDS}
          connection={connection}
          date={date}
          sending={sending}
          resend={unanswered.has(unit.id)}
          onConfirm={() => void confirm()}
        />
      )}
    </FloorFrame>
  );
}
