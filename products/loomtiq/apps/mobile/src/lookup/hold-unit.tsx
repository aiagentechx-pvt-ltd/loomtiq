import type { HoldReason } from '@loomtiq/contracts';
import {
  BigReadout,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MessageText,
  PickRow,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import type { ScreenProps } from '../navigation/routes';
import { useBackPress } from '../navigation/use-back-press';
import { ConfirmChange, useStepDate } from './confirm-change';
import { useHoldUnit, type SentHold } from './use-hold-unit';
import type { UnitStep } from './use-unit-step';

const NO_VALUE = '—';

const CONFIRM_WORDS = {
  confirm: 'floor.lookup.hold.confirm',
  sending: 'floor.lookup.hold.off.sending',
  noBranchDate: 'floor.lookup.hold.off.noBranchDate',
} as const;

interface HoldUnitProps extends UnitStep<SentHold>, Pick<ScreenProps, 'connection' | 'device'> {
  reasons: readonly HoldReason[];
}

function ReasonChoice({
  reasons,
  onChoose,
}: {
  reasons: readonly HoldReason[];
  onChoose: (reason: HoldReason) => void;
}) {
  return (
    <FieldCard>
      <MessageText messageKey="floor.lookup.hold.chooseReason" />
      {reasons.map((reason) => (
        <PickRow key={reason.code} text={reason.label} onPress={() => onChoose(reason)} />
      ))}
    </FieldCard>
  );
}

/** One hold from the lookup: choose the reason, confirm. `back` returns to the unit's card. */
export function HoldUnit(props: HoldUnitProps) {
  const { unit, connection, device, unanswered, reasons } = props;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const date = useStepDate(connection);
  const { reason, choose, isReasonLocked, notice, confirm, sending, leave } = useHoldUnit({
    ...props,
    businessDate: date.businessDate,
  });
  useBackPress(leave);

  return (
    <FloorFrame
      titleKey="floor.lookup.putOnHold"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: leave }}
    >
      <FieldCard>
        <BigReadout text={unit.code} />
        <LabelValueGrid
          items={[{ labelKey: 'floor.lookup.hold.reason', text: reason?.label ?? NO_VALUE }]}
        />
      </FieldCard>
      {notice !== undefined && <NoticeCard notice={notice} />}
      {reason !== undefined && (
        <ConfirmChange
          words={CONFIRM_WORDS}
          connection={connection}
          date={date}
          sending={sending}
          resend={unanswered.has(unit.id)}
          onConfirm={() => void confirm()}
        />
      )}
      {!isReasonLocked && <ReasonChoice reasons={reasons} onChoose={choose} />}
    </FloorFrame>
  );
}
