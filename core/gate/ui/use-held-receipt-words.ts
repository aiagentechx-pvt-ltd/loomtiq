import { gateStopErrors, type GateStop } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { ReceiptChoice } from './receipt-picker';

/**
 * The words of a refused command. The server does not name the receipt that is on a held vehicle, so
 * the held list tells which one it is. A person who may not see that list learns it when the command
 * named only one.
 */
export function useHeldReceiptWords(
  choices: readonly ReceiptChoice[],
  heldStops: readonly GateStop[],
) {
  const t = useMessages();
  return (
    failure: { code: string | null; message: string },
    sentReceiptIds: readonly string[],
  ): string => {
    if (failure.code !== gateStopErrors.expectedReceiptHeld.code) {
      return failure.message;
    }
    for (const stop of heldStops) {
      const receipt = stop.expectedReceipts.find((entry) => sentReceiptIds.includes(entry.id));
      if (receipt?.number) {
        return t('gate.stop.receiptHeld', { number: receipt.number, vehicle: stop.vehicleRef });
      }
    }
    const [onlyId, ...otherIds] = sentReceiptIds;
    const named = choices.find((choice) => choice.expectedReceiptId === onlyId);
    return named && otherIds.length === 0
      ? t('gate.stop.receiptHeldSomewhere', { number: named.expectedReceiptNumber })
      : failure.message;
  };
}
