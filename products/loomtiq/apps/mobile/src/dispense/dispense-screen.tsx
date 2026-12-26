import { useCallback, useState } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  DataText,
  FieldButton,
  FloorFrame,
  MessageText,
  TextField,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { wordsNotice } from '../commands/send-failure';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { quantityText, unitText } from '../lookup/quantity-text';
import type { ScreenProps } from '../navigation/routes';
import { useBusinessDate, type BusinessDateLoad } from '../putaway/putaway-queue';
import { FieldScanDock } from '../scan/scan-handling';
import { DoneCard, OrderWork, StepsCard } from './dispense-cards';
import { useDispense } from './use-dispense';

/** The digits before and after the point, and the point. */
const QUANTITY_LENGTH = inventoryReadLimits.integerDigits + 1 + inventoryReadLimits.decimalDigits;

const DATE_REASONS: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
  loading: 'floor.receive.off.dateLoading',
  failed: 'floor.receive.off.dateFailed',
  none: 'floor.receive.off.noBranchDate',
  date: undefined,
};

/** Why the send button is off, or nothing when it may be pressed. A repeated send keeps its own date. */
function sendOffReason({
  connection,
  sending,
  resend,
  businessDate,
}: {
  connection: Reachability;
  sending: boolean;
  resend: boolean;
  businessDate: BusinessDateLoad;
}): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  return resend ? undefined : DATE_REASONS[businessDate.kind];
}

/** The quantity to dispense. While it is sent, or its answer is not known, it can only be read. */
function QuantityEntry({
  entered,
  isLocked,
  onEnter,
}: {
  entered: { value: string; unit: string };
  isLocked: boolean;
  onEnter: (value: string) => void;
}) {
  if (isLocked) return <DataText text={quantityText(entered)} />;
  return (
    <>
      <TextField
        labelKey="production.dispense.quantity"
        text={entered.value}
        onChangeText={onEnter}
        limit={QUANTITY_LENGTH}
      />
      <MessageText
        messageKey="production.dispense.enterIn"
        values={{ unit: unitText(entered.unit) }}
        variant="support"
      />
    </>
  );
}

/** Dispensing against a production order: scan the order, scan the lot, enter the quantity, send. */
export function DispenseScreen({ back, connection, device, person }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [dateRound, setDateRound] = useState(0);
  const rereadDate = useCallback(() => setDateRound((before) => before + 1), []);
  const businessDate = useBusinessDate(dateRound);
  useWhenConnectionReturns(connection, rereadDate);
  const dispense = useDispense(connection, person.employeeCode);
  const { work, sending, resend } = dispense;
  const { order, choice } = work;
  const isLocked = sending || resend;

  return (
    <FloorFrame
      titleKey="production.dispense.title"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={
        <FieldScanDock
          onScan={(code) => void dispense.handleScan(code)}
          lastCode={dispense.lastCode}
          placeholderKey={
            order === undefined ? 'production.dispense.scanOrder' : 'production.dispense.scanLot'
          }
          focusLent={choice !== undefined && !isLocked}
          onCameraRefused={() => dispense.setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <DoneCard last={dispense.lastDispensing} />
      <OrderWork work={work} onChoose={dispense.choose} />
      <StepsCard work={work} />
      {choice !== undefined && (
        <QuantityEntry
          entered={{ value: work.enteredQuantity, unit: choice.stock.onHand.unit }}
          isLocked={isLocked}
          onEnter={dispense.enterQuantity}
        />
      )}
      {dispense.notice !== undefined && <NoticeCard notice={dispense.notice} />}
      {choice !== undefined && (
        <FieldButton
          labelKey="production.dispense.confirm"
          tone="primary"
          onPress={() =>
            void dispense.confirm(businessDate.kind === 'date' ? businessDate.date : undefined)
          }
          offReasonKey={sendOffReason({ connection, sending, resend, businessDate })}
        />
      )}
      {businessDate.kind === 'failed' && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={rereadDate} />
      )}
      {order !== undefined && !isLocked && (
        <FieldButton labelKey="production.dispense.otherOrder" onPress={dispense.startOver} />
      )}
    </FloorFrame>
  );
}
