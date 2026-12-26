import { useCallback, useState, type ReactNode } from 'react';
import { inventoryReadLimits, type ProductionOrder } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  BigReadout,
  DataText,
  FieldButton,
  FieldCard,
  FloorFrame,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { quantityText } from '../lookup/quantity-text';
import { itemText } from '../lookup/unit-lines';
import type { ScreenProps } from '../navigation/routes';
import { useBusinessDate, type BusinessDateLoad, type ReadDateNow } from '../putaway/putaway-queue';
import { FieldScanDock } from '../scan/scan-handling';

/** What a quantity field takes: the digits before and after the point, and the point. */
export const QUANTITY_LENGTH =
  inventoryReadLimits.integerDigits + 1 + inventoryReadLimits.decimalDigits;

const WORDS_SEPARATOR = ' · ';

const DATE_REASONS: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
  loading: 'floor.receive.off.dateLoading',
  failed: 'floor.receive.off.dateFailed',
  none: 'floor.receive.off.noBranchDate',
  date: undefined,
};

/** What `useOrderTask` gives that every such screen shows alike. */
interface TaskState {
  work: { order: ProductionOrder | undefined };
  notice: Notice | undefined;
  setNotice: (notice: Notice | undefined) => void;
  lastCode: string | undefined;
  scanning: boolean;
  handleScan: (code: string) => Promise<void>;
  sending: boolean;
  resend: boolean;
  startOver: () => void;
}

/** Why the send button is off, or nothing when it may be pressed. A repeated send keeps its own date. */
function sendOffReason(
  { sending, resend, scanning }: TaskState,
  connection: ScreenProps['connection'],
  businessDate: BusinessDateLoad,
): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  if (resend) return undefined;
  return scanning ? 'production.off.scanning' : DATE_REASONS[businessDate.kind];
}

function OrderCard({ order }: { order: ProductionOrder }) {
  return (
    <FieldCard labelKey="production.dispense.order">
      <BigReadout text={order.number ?? ''} />
      <DataText
        text={[itemText(order.item, order.variant), quantityText(order.quantity)].join(
          WORDS_SEPARATOR,
        )}
      />
    </FieldCard>
  );
}

interface OrderTaskScreenProps {
  screen: ScreenProps;
  task: TaskState;
  titleKey: MessageKey;
  /** What to scan once the order is known. */
  scanKey: MessageKey;
  sendKey: MessageKey;
  /** Everything was scanned, so the fields and the send button show. */
  isReady: boolean;
  /** The command is made with the date that `readDateNow` gives, not with one read earlier. */
  onSend: (readDateNow: ReadDateNow) => void;
  /** What was saved last, above the order. */
  done: ReactNode;
  children: ReactNode;
}

/** The page of work at an order: what was saved last, the order, the work itself, what went wrong, and the send. */
export function OrderTaskScreen({ screen, task, children, ...parts }: OrderTaskScreenProps) {
  const { back, connection, device } = screen;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [dateRound, setDateRound] = useState(0);
  const rereadDate = useCallback(() => setDateRound((before) => before + 1), []);
  const { businessDate, readDateNow } = useBusinessDate(dateRound);
  useWhenConnectionReturns(connection, rereadDate);
  const { order } = task.work;
  const isLocked = task.sending || task.resend;

  return (
    <FloorFrame
      titleKey={parts.titleKey}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={
        <FieldScanDock
          onScan={(code) => void task.handleScan(code)}
          lastCode={task.lastCode}
          placeholderKey={order === undefined ? 'production.dispense.scanOrder' : parts.scanKey}
          focusLent={parts.isReady && !isLocked}
          onCameraRefused={() => task.setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      {parts.done}
      {order !== undefined && <OrderCard order={order} />}
      {children}
      {task.notice !== undefined && <NoticeCard notice={task.notice} />}
      {parts.isReady && (
        <FieldButton
          labelKey={parts.sendKey}
          tone="primary"
          onPress={() => parts.onSend(readDateNow)}
          offReasonKey={sendOffReason(task, connection, businessDate)}
        />
      )}
      {businessDate.kind === 'failed' && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={rereadDate} />
      )}
      {order !== undefined && !isLocked && (
        <FieldButton labelKey="production.dispense.otherOrder" onPress={task.startOver} />
      )}
    </FloorFrame>
  );
}
