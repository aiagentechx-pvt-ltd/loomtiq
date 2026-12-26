import { useEffect, useRef, useState } from 'react';
import type { DispenseCommand, DispenseResult } from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { readOrder } from './dispense-reads';
import {
  NOTHING_SCANNED,
  afterDispensing,
  withChoice,
  withoutStock,
  type DispenseWork,
  type StockChoice,
} from './dispense-steps';
import { unansweredDispensings, type SentDispensing } from './unanswered-dispensing';
import { useDispenseScans } from './use-dispense-scans';
import { useDispenseSend } from './use-dispense-send';

/** The last dispensing that was saved, shown above the next one. */
export interface LastDispensing {
  itemCode: string;
  quantity: DispenseCommand['quantity'];
  /** The answer said only that an earlier send was saved, so the operator is told to check it. */
  wasAlreadySaved: boolean;
}

/** What the operator has done so far. It starts with a dispensing of theirs that has no answer yet, if there is one. */
function useDispenseWork(employeeCode: string) {
  const api = useFieldApi();
  const [work, setWork] = useState<DispenseWork>(
    () => unansweredDispensings.get(employeeCode)?.work ?? NOTHING_SCANNED,
  );
  /** Counts the sends: a read of the order that started before the newest one has older totals. */
  const sends = useRef(0);

  /** The limits and totals may have changed. Without an answer the old ones stay, because the server judges. */
  const rereadOrder = () => {
    const orderId = work.order?.orderId;
    if (orderId === undefined) {
      return;
    }
    const sendsBefore = sends.current;
    readOrder(api, orderId).then(
      (order) =>
        setWork((now) =>
          now.order?.orderId === orderId && sendsBefore === sends.current ? { ...now, order } : now,
        ),
      // The connection strip already reports a failed call.
      () => undefined,
    );
  };
  return { work, setWork, sends, rereadOrder };
}

/** Counts scans, so that only the newest one's answer is used, and none once the screen is left. */
function useScanTurn() {
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );
  return turn;
}

/** One operator's work at an order: its scans, the quantity, and the sends that post it. */
export function useDispense(connection: Reachability, employeeCode: string) {
  const { work, setWork, sends, rereadOrder } = useDispenseWork(employeeCode);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unansweredDispensings.has(employeeCode)
      ? wordsNotice('production.dispense.sendFailed')
      : undefined,
  );
  const [lastDispensing, setLastDispensing] = useState<LastDispensing>();
  const turn = useScanTurn();

  const onSaved = ({ command, itemCode }: SentDispensing, result: DispenseResult | undefined) => {
    setLastDispensing({
      itemCode,
      quantity: command.quantity,
      wasAlreadySaved: result === undefined,
    });
    if (result === undefined) {
      setWork(withoutStock);
      rereadOrder();
    } else {
      setWork((now) => afterDispensing(now, result));
    }
  };
  const { isSending, sending, unanswered, send } = useDispenseSend({
    employeeCode,
    onSaved,
    onRefused: rereadOrder,
    setNotice,
  });

  const lockedBy = () => {
    if (isSending.current) {
      return wordsNotice('floor.receive.off.sending');
    }
    return unanswered === undefined ? undefined : wordsNotice('production.dispense.locked');
  };
  const scans = useDispenseScans({ work, setWork, setNotice, connection, lockedBy, turn });

  return {
    ...scans,
    work,
    notice,
    setNotice,
    lastDispensing,
    sending,
    resend: unanswered !== undefined,
    choose: (choice: StockChoice) => setWork((now) => withChoice(now, choice)),
    enterQuantity: (enteredQuantity: string) => setWork((now) => ({ ...now, enteredQuantity })),
    startOver: () => {
      // The answer to a scan still on its way must not bring the old order back.
      turn.current += 1;
      setNotice(undefined);
      setWork(NOTHING_SCANNED);
    },
    confirm: (businessDate: string | undefined) => {
      sends.current += 1;
      return send(work, businessDate);
    },
  };
}
