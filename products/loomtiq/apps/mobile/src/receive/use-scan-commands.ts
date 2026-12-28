import {
  closePalletSchema,
  recordReceivedUnitSchema,
  type ReceivedPackages,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { wordsNotice } from '../commands/send-failure';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { DATE_REASONS, type PalletInHand } from './receive-pallets';
import type { Judgement } from './use-unloading-action';
import type { useScanDisplay } from './use-scan-display';
import {
  useScanSends,
  type PreparedScan,
  type ScanSend,
  type UnansweredScans,
} from './use-scan-sends';

interface CommandInput {
  goodsReceiptId: string;
  readDateNow: ReadDateNow;
  unanswered: UnansweredScans;
  display: ReturnType<typeof useScanDisplay>;
  /** The server said the pallet in hand is closed, or a close went through. */
  putDownPallet: () => void;
  /** The server answered, either way: the receipt, its units and its pallets are read again. */
  readAgain: (judgement: Judgement) => void;
}

/** The send made with the date of now, or why there is none. */
async function prepareWithDateNow(
  readDateNow: ReadDateNow,
  newSend: (businessDate: string) => ScanSend,
): Promise<PreparedScan> {
  const now = await readDateNow();
  return now.kind === 'date' ? newSend(now.date) : { notice: wordsNotice(DATE_REASONS[now.kind]) };
}

/**
 * The commands a scan sends: record a unit, close a pallet. A command is built once per intent, with
 * the branch date of that moment, and a new one is built only after the earlier one was judged.
 */
export function useScanCommands(input: CommandInput) {
  const { goodsReceiptId, display } = input;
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
  const start = (prepare: () => Promise<PreparedScan>) => {
    display.setNotice(undefined);
    void sends.send(prepare);
  };
  const startNew = (newSend: (businessDate: string) => ScanSend) =>
    start(() => prepareWithDateNow(input.readDateNow, newSend));
  const pending = sends.unanswered;
  return {
    sending: sends.sending,
    notice: sends.notice,
    busy: sends.busy,
    clearNotice: sends.clearNotice,
    record: (pallet: PalletInHand, found: ReceivedPackages['rows'][number]) => {
      startNew((businessDate) => ({
        kind: 'record',
        command: recordReceivedUnitSchema.parse({
          commandId: newUuidV7(),
          businessDate,
          goodsReceiptId,
          packageId: found.packageId,
          attributes: [],
          pallet,
        }),
      }));
    },
    close: (palletCode: string) => {
      startNew((businessDate) => ({
        kind: 'close',
        command: closePalletSchema.parse({
          commandId: newUuidV7(),
          businessDate,
          goodsReceiptId,
          palletCode,
        }),
      }));
    },
    sendAgain: pending === undefined ? undefined : () => start(() => Promise.resolve(pending)),
  };
}
