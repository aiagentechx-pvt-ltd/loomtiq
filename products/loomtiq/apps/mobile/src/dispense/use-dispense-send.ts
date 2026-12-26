import { useRef, useState } from 'react';
import {
  dispenseCommandSchema,
  dispenseResultSchema,
  productionFloorPaths,
  type DispenseResult,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { dispenseFailure } from './dispense-notices';
import type { DispenseWork } from './dispense-steps';
import { unansweredDispensings, type SentDispensing } from './unanswered-dispensing';

/** The dispensing of the chosen stock, or nothing when the quantity is not a number above zero. The button is off without stock or a date. */
function newDispensing(
  work: DispenseWork,
  businessDate: string | undefined,
): SentDispensing | undefined {
  const { choice, enteredQuantity } = work;
  if (choice === undefined || businessDate === undefined) {
    return undefined;
  }
  const { lineId, stock } = choice;
  const quantity = dispenseCommandSchema.shape.quantity.safeParse({
    value: enteredQuantity.trim(),
    unit: stock.onHand.unit,
  });
  if (!quantity.success) {
    return undefined;
  }
  const command = dispenseCommandSchema.parse({
    commandId: newUuidV7(),
    businessDate,
    orderLineId: lineId,
    stockKeyId: stock.stockKeyId,
    quantity: quantity.data,
  });
  return { command, itemCode: stock.item.code, work };
}

interface SendOptions {
  employeeCode: string;
  /** Without a result the server said only that an earlier send was saved. */
  onSaved: (sent: SentDispensing, result: DispenseResult | undefined) => void;
  onRefused: () => void;
  setNotice: (notice: Notice | undefined) => void;
}

/** Sends one dispensing, and keeps it to send again as it was while its outcome is not known. */
export function useDispenseSend({ employeeCode, onSaved, onRefused, setNotice }: SendOptions) {
  const api = useFieldApi();
  const isSending = useRef(false);
  const [sending, setSending] = useState(false);
  const [unanswered, setUnanswered] = useState(() => unansweredDispensings.get(employeeCode));

  const keep = (sent: SentDispensing | undefined) => {
    setUnanswered(sent);
    if (sent === undefined) {
      unansweredDispensings.delete(employeeCode);
    } else {
      unansweredDispensings.set(employeeCode, sent);
    }
  };

  const showFailure = (error: unknown, sent: SentDispensing) => {
    const { outcome, notice } = dispenseFailure(error);
    const mayBeSaved =
      outcome === 'unknown' || (outcome === 'notJudged' && unanswered !== undefined);
    keep(mayBeSaved ? sent : undefined);
    if (outcome === 'alreadySaved') {
      onSaved(sent, undefined);
      return;
    }
    setNotice(notice);
    if (outcome === 'refused') {
      onRefused();
    }
  };

  const send = async (work: DispenseWork, businessDate: string | undefined) => {
    if (isSending.current) {
      return;
    }
    const sent = unanswered ?? newDispensing(work, businessDate);
    if (sent === undefined) {
      setNotice(wordsNotice('production.dispense.quantityInvalid'));
      return;
    }
    isSending.current = true;
    setSending(true);
    setNotice(undefined);
    // Kept before it goes out: the screen may be gone when the answer comes.
    unansweredDispensings.set(employeeCode, sent);
    try {
      const result = await api.send(
        productionFloorPaths.dispense,
        sent.command,
        dispenseResultSchema,
      );
      keep(undefined);
      onSaved(sent, result);
    } catch (error) {
      showFailure(error, sent);
    } finally {
      isSending.current = false;
      setSending(false);
    }
  };

  return { isSending, sending, unanswered, send };
}
