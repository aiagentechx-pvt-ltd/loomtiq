import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  dispenseCommandSchema,
  dispenseResultSchema,
  productionFloorPaths,
  type DispenseCommand,
  type DispenseResult,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { dispenseFailure } from './dispense-notices';
import { readOrder } from './dispense-reads';
import {
  NOTHING_SCANNED,
  afterDispensing,
  withChoice,
  type DispenseWork,
  type StockChoice,
} from './dispense-steps';
import { useDispenseScans } from './use-dispense-scans';

/** The last dispensing that was saved, shown above the next one. */
export interface LastDispensing {
  itemCode: string;
  quantity: DispenseCommand['quantity'];
  /** The answer said only that an earlier send was saved, so the operator is told to check it. */
  wasAlreadySaved: boolean;
}

/** A dispensing sent whose outcome is not known. It is the only thing that may be sent until the server answers (rule 11). */
type Unanswered = DispenseCommand | undefined;

/** The command for the chosen stock, or nothing when the quantity is not a number above zero. The button is off without stock or a date. */
function newCommand(
  { choice, quantityText }: DispenseWork,
  businessDate: string | undefined,
): DispenseCommand | undefined {
  if (choice === undefined || businessDate === undefined) {
    return undefined;
  }
  const { lineId, stock } = choice;
  const quantity = dispenseCommandSchema.shape.quantity.safeParse({
    value: quantityText.trim(),
    unit: stock.onHand.unit,
  });
  return quantity.success
    ? dispenseCommandSchema.parse({
        commandId: newUuidV7(),
        businessDate,
        orderLineId: lineId,
        stockKeyId: stock.stockKeyId,
        quantity: quantity.data,
      })
    : undefined;
}

/** Sends one dispensing, and keeps it to send again while its outcome is not known. */
function useDispenseSend(
  work: DispenseWork,
  after: {
    saved: (sent: DispenseCommand, result: DispenseResult | undefined) => void;
    refused: () => void;
    setNotice: (notice: Notice | undefined) => void;
  },
) {
  const api = useFieldApi();
  const isSending = useRef(false);
  const [sending, setSending] = useState(false);
  const [unanswered, setUnanswered] = useState<Unanswered>();

  const send = async (businessDate: string | undefined) => {
    if (isSending.current) {
      return;
    }
    const command = unanswered ?? newCommand(work, businessDate);
    if (command === undefined) {
      after.setNotice(wordsNotice('production.dispense.quantityInvalid'));
      return;
    }
    isSending.current = true;
    setSending(true);
    after.setNotice(undefined);
    try {
      const result = await api.send(productionFloorPaths.dispense, command, dispenseResultSchema);
      setUnanswered(undefined);
      after.saved(command, result);
    } catch (error) {
      const { outcome, notice } = dispenseFailure(error);
      if (outcome === 'unknown') {
        setUnanswered(command);
      } else if (outcome !== 'notJudged') {
        setUnanswered(undefined);
      }
      if (outcome === 'alreadySaved') {
        after.saved(command, undefined);
        return;
      }
      after.setNotice(notice);
      if (outcome === 'refused') {
        after.refused();
      }
    } finally {
      isSending.current = false;
      setSending(false);
    }
  };

  return { isSending, sending, unanswered, send };
}

/** Reads the order again: its limits and totals may have changed. Without an answer the old ones stay, because the server judges. */
function useOrderReread(
  { order: shown }: DispenseWork,
  setWork: Dispatch<SetStateAction<DispenseWork>>,
) {
  const api = useFieldApi();
  return () => {
    const orderId = shown?.orderId;
    if (orderId === undefined) {
      return;
    }
    readOrder(api, orderId).then(
      (order) => setWork((now) => (now.order?.orderId === order.orderId ? { ...now, order } : now)),
      // The connection strip already reports a failed call.
      () => undefined,
    );
  };
}

/** One operator's work at an order: its scans, the quantity, and the sends that post it. */
export function useDispense(connection: Reachability) {
  const [work, setWork] = useState<DispenseWork>(NOTHING_SCANNED);
  const [notice, setNotice] = useState<Notice>();
  const [lastDispensing, setLastDispensing] = useState<LastDispensing>();
  const rereadOrder = useOrderReread(work, setWork);
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const saved = (sent: DispenseCommand, result: DispenseResult | undefined) => {
    setLastDispensing({
      itemCode: work.choice?.stock.item.code ?? '',
      quantity: sent.quantity,
      wasAlreadySaved: result === undefined,
    });
    if (result === undefined) {
      setWork({ ...NOTHING_SCANNED, order: work.order });
      rereadOrder();
    } else {
      setWork(afterDispensing(work, result));
    }
  };
  const { isSending, sending, unanswered, send } = useDispenseSend(work, {
    saved,
    refused: rereadOrder,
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
    choose: (choice: StockChoice) => setWork(withChoice(work, choice)),
    enterQuantity: (quantityText: string) => setWork({ ...work, quantityText }),
    startOver: () => {
      setNotice(undefined);
      setWork(NOTHING_SCANNED);
    },
    confirm: (businessDate: string | undefined) => {
      // An answer to a scan still on its way must not change what is being sent.
      turn.current += 1;
      return send(businessDate);
    },
  };
}
