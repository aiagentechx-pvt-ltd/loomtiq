import { useState } from 'react';
import { receivedUnitPaths, receivedUnitsSchema, type ReceivedUnits } from '@loomtiq/contracts';
import { useRead } from '../lookup/use-read';

const RECEIPT_ID = '{goodsReceiptId}';

/**
 * The units and pallets already on the receipt, read again with every `round`. Once read they stay
 * on show until a newer answer arrives, so a failed re-read never forgets a pallet.
 */
export function useReceivedUnits(goodsReceiptId: string, round: number): ReceivedUnits | undefined {
  const result = useRead(
    receivedUnitPaths.receivedUnits.replace(RECEIPT_ID, goodsReceiptId),
    round,
    receivedUnitsSchema,
  );
  const [shown, setShown] = useState<ReceivedUnits>();
  if (result.kind === 'ready' && result.value !== shown) setShown(result.value);
  return result.kind === 'ready' ? result.value : shown;
}
