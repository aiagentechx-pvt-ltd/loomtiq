import {
  closePalletSchema,
  recordReceivedUnitSchema,
  type ReceivedPackages,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import type { BusinessDateLoad } from '../putaway/putaway-queue';
import type { PalletInHand } from './receive-pallets';
import type { Judgement } from './use-unloading-action';
import type { useScanDisplay } from './use-scan-display';
import { useScanSends, type ScanSend, type UnansweredScans } from './use-scan-sends';

interface CommandInput {
  goodsReceiptId: string;
  businessDate: BusinessDateLoad;
  unanswered: UnansweredScans;
  display: ReturnType<typeof useScanDisplay>;
  /** The server said the pallet in hand is closed, or a close went through. */
  putDownPallet: () => void;
  /** The server answered, either way: the receipt, its units and its pallets are read again. */
  readAgain: (judgement: Judgement) => void;
}

/**
 * The commands a scan sends: record a unit, close a pallet. A command is built once per intent, with
 * the branch date it was first built with, and a new one is built only after the earlier one was judged.
 */
export function useScanCommands(input: CommandInput) {
  const { goodsReceiptId, businessDate, display } = input;
  const sends = useScanSends(goodsReceiptId, input.unanswered, {
    recorded: (result) => {
      display.setRecordedOn({ packageId: result.packageId, palletCode: result.pallet.code });
      display.setAnsweredCount({
        palletCode: result.pallet.code,
        unitCount: result.pallet.unitCount,
      });
    },
    closed: (result) => {
      input.putDownPallet();
      display.setClosed({ palletCode: result.palletCode, unitCount: result.unitCount });
    },
    palletWasClosed: input.putDownPallet,
    judged: input.readAgain,
    settled: () => display.setNotice(undefined),
  });
  const start = (attempt: ScanSend) => {
    display.setNotice(undefined);
    void sends.send(attempt);
  };
  const pending = sends.unanswered;
  return {
    sending: sends.sending,
    notice: sends.notice,
    busy: sends.busy,
    clearNotice: sends.clearNotice,
    record: (pallet: PalletInHand, found: ReceivedPackages['rows'][number]) => {
      if (businessDate.kind !== 'date') return;
      start({
        kind: 'record',
        command: recordReceivedUnitSchema.parse({
          commandId: newUuidV7(),
          businessDate: businessDate.date,
          goodsReceiptId,
          packageId: found.packageId,
          attributes: [],
          pallet,
        }),
      });
    },
    close: (palletCode: string) => {
      if (businessDate.kind !== 'date') return;
      start({
        kind: 'close',
        command: closePalletSchema.parse({
          commandId: newUuidV7(),
          businessDate: businessDate.date,
          goodsReceiptId,
          palletCode,
        }),
      });
    },
    sendAgain: pending === undefined ? undefined : () => start(pending),
  };
}
