import { useEffect, useRef } from 'react';
import { gateStopLimits, type GateStopReason, type GateStopResult } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  BigReadout,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MessageText,
  PickRow,
  TextField,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { ConfirmChange, useStepDate } from '../lookup/confirm-change';
import type { SavedAtGate, ScreenProps } from '../navigation/routes';
import { useBackPress } from '../navigation/use-back-press';
import type { SendTarget } from '../production/use-kept-send';
import { useStopSend, type StopSendOptions, type StopWork } from './use-stop-commands';

const NO_VALUE = '—';

const SEND_WORDS = {
  confirm: 'floor.gate.stop.send',
  sending: 'floor.receive.off.sending',
  noBranchDate: 'floor.receive.off.noBranchDate',
} as const;

interface StopSheetProps<Command> extends Omit<StopSendOptions<Command>, 'onSaved'> {
  screen: ScreenProps;
  titleKey: MessageKey;
  /** What the pass list says once the stop was saved. */
  savedKey: SavedAtGate['messageKey'];
  vehicle: string;
  reasons: readonly GateStopReason[];
  target: SendTarget<Command, StopWork, GateStopResult>;
  /** Closes the sheet with nothing sent. */
  close: () => void;
}

/** Whether the sheet is still on the screen, for an answer that comes late. */
function useIsOpen() {
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  return isOpen;
}

/** Why a vehicle is held or turned away: a reason, a note, and one send. Then the pass list opens. */
export function StopSheet<Command>(props: StopSheetProps<Command>) {
  const { screen, vehicle, reasons, target, keptUnder, commandOf, close } = props;
  const { connection, device, back, backTo } = screen;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const date = useStepDate(connection);
  const isOpen = useIsOpen();
  const stop = useStopSend(target, {
    keptUnder,
    commandOf,
    onRefused: props.onRefused,
    onSaved: () => {
      // An answer that comes after the guard went elsewhere must not take them from there.
      if (!isOpen.current) return;
      backTo({ name: 'gatePasses', saved: { messageKey: props.savedKey, vehicle } });
    },
  });
  // With a send on its way or unanswered the pass offers nothing else, so Back leaves it too.
  const leave = stop.isLocked ? back : close;
  useBackPress(leave);

  return (
    <FloorFrame
      titleKey={props.titleKey}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: leave }}
    >
      <FieldCard>
        <BigReadout text={vehicle} />
        <LabelValueGrid
          items={[{ labelKey: 'floor.gate.stop.reason', text: stop.reason?.label ?? NO_VALUE }]}
        />
      </FieldCard>
      {stop.notice !== undefined && <NoticeCard notice={stop.notice} />}
      {!stop.isLocked && <ReasonChoice reasons={reasons} onChoose={stop.choose} />}
      {stop.reason !== undefined && (
        <>
          {!stop.isLocked && (
            <TextField
              labelKey="floor.gate.stop.note"
              text={stop.note}
              onChangeText={stop.writeNote}
              limit={gateStopLimits.noteLength}
              error={stop.noteError}
            />
          )}
          <MessageText messageKey="floor.gate.stop.photosOnWeb" variant="support" />
          <ConfirmChange
            words={SEND_WORDS}
            connection={connection}
            date={date}
            sending={stop.sending}
            resend={stop.resend}
            onConfirm={() => void stop.confirm(date.readDateNow)}
          />
        </>
      )}
    </FloorFrame>
  );
}

function ReasonChoice({
  reasons,
  onChoose,
}: {
  reasons: readonly GateStopReason[];
  onChoose: (reason: GateStopReason) => void;
}) {
  return (
    <FieldCard>
      <MessageText messageKey="floor.gate.stop.chooseReason" />
      {reasons.map((reason) => (
        <PickRow key={reason.code} text={reason.label} onPress={() => onChoose(reason)} />
      ))}
    </FieldCard>
  );
}
