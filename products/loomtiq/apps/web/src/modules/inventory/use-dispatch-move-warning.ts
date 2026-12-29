import { useState } from 'react';
import type { MovementListActions } from '@loomtiq/inventory/ui';
import { httpShippingApi, type ShippingApi } from '@loomtiq/shipping/ui';
import { useMessages } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { allowsScreen } from '../registry';

/** A dispatch read still open after this long is treated as a failed check. */
const DISPATCH_READ_WAIT_MS = 5000;

/**
 * The numbers of the ready dispatches of the stock, each once and newest first, and if every read
 * answered in time.
 */
async function readyDispatchNumbers(shipping: ShippingApi, stockKeyIds: readonly string[]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitEnd = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('The dispatch read did not settle.')),
      DISPATCH_READ_WAIT_MS,
    );
  });
  const reads = await Promise.allSettled(
    stockKeyIds.map((stockKeyId) =>
      Promise.race([shipping.readyDispatchesOfStock(stockKeyId), waitEnd]),
    ),
  );
  clearTimeout(timer);
  const answered = reads.filter((read) => read.status === 'fulfilled');
  const numberById = new Map(
    answered.flatMap((read) => read.value).map(({ dispatchId, number }) => [dispatchId, number]),
  );
  // Dispatch ids grow with time, and the server orders one read by them too.
  const newestFirst = [...numberById].sort(([left], [right]) => right.localeCompare(left));
  return {
    numbers: newestFirst.map(([, number]) => number),
    isComplete: answered.length === reads.length,
  };
}

/**
 * The warning before stock on a ready dispatch is moved, or undefined for a person who may not see
 * dispatches. A dispatch that was found is named even when another read failed. A failed check alone
 * still lets the person move, and asks for no second confirmation.
 */
export function useDispatchMoveWarning(
  menu: MenuResponse | null,
): MovementListActions['moveWarning'] {
  const t = useMessages();
  const [shipping] = useState(() => httpShippingApi());
  if (!menu || !allowsScreen(menu, 'shipping.dispatch.view')) return undefined;
  return async (stockKeyIds) => {
    const { numbers, isComplete } = await readyDispatchNumbers(shipping, stockKeyIds);
    const [number] = numbers;
    if (number === undefined) {
      return isComplete
        ? undefined
        : { text: t('inventory.stock.move.couldNotCheck'), confirmAgain: false };
    }
    const text =
      numbers.length === 1
        ? t('inventory.stock.move.onDispatch', { number })
        : t('inventory.stock.move.onDispatches', { numbers: numbers.join(', ') });
    return { text, confirmAgain: true };
  };
}
