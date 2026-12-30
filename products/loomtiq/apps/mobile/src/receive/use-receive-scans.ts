import { useEffect } from 'react';
import type { ReceivedPackages, ReceivedUnits } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { wordsNotice } from '../commands/send-failure';
import type { BusinessDateLoad, ReadDateNow } from '../putaway/putaway-queue';
import { palletTypeChoices, recordingOffReason, sameLabel, unitsOnPallet } from './receive-pallets';
import type { PackageTypesLoad } from './receive-read';
import { usePalletInHand } from './use-pallet-in-hand';
import { useScanCommands } from './use-scan-commands';
import { useScanDisplay } from './use-scan-display';
import { useScanHandler } from './use-scan-handler';
import type { UnansweredScans } from './use-scan-sends';
import type { Judgement } from './use-unloading-action';

interface ScanInput {
  goodsReceiptId: string;
  receiptStatus: string;
  packages: readonly ReceivedPackages['rows'][number][];
  packageTypes: PackageTypesLoad;
  typeLabels: ReadonlyMap<string, string>;
  units: ReceivedUnits | undefined;
  businessDate: BusinessDateLoad;
  readDateNow: ReadDateNow;
  connection: Reachability;
  unanswered: UnansweredScans;
  /** The receipt, its units and its pallets are to be read again: the server answered. */
  readAgain: (judgement: Judgement) => void;
}

/** The units on the pallet in hand: what the server just answered, until a newer read of the receipt arrives. */
function unitsInHand(
  inHand: { code: string } | undefined,
  answered: { palletCode: string; unitCount: number } | undefined,
  units: ReceivedUnits | undefined,
): number {
  if (inHand === undefined) return 0;
  if (answered !== undefined && sameLabel(answered.palletCode, inHand.code)) {
    return answered.unitCount;
  }
  return unitsOnPallet(units, inHand.code);
}

/** The batch that is open: what it may take, and what its answers change on the unloading screen. */
function openBatch(
  input: ScanInput,
  { batchPallet, takeAnother, endBatch }: ReturnType<typeof usePalletInHand>,
  display: ReturnType<typeof useScanDisplay>,
) {
  const { goodsReceiptId, packages, units, packageTypes, typeLabels, unanswered } = input;
  if (batchPallet === undefined) return undefined;
  return {
    goodsReceiptId,
    packages,
    units,
    packageTypes: packageTypes.kind === 'ready' ? packageTypes.rows : [],
    typeLabels,
    pallet: batchPallet,
    readDateNow: input.readDateNow,
    unanswered,
    palletWasClosed: takeAnother,
    judged: () => input.readAgain('applied'),
    close: () => {
      // The delivery then asks for this command to be sent again, as after a single scan.
      if (unanswered.has(goodsReceiptId)) {
        display.setNotice(wordsNotice('floor.receive.record.unknown'));
      }
      endBatch();
    },
  };
}

/** A batch waits for a scan that is being sent or has no answer yet, and is off where recording is off. */
function batchOffReason(
  offReasonKey: MessageKey | undefined,
  busy: 'sending' | 'locked' | undefined,
): MessageKey | undefined {
  if (offReasonKey !== undefined) return offReasonKey;
  if (busy === undefined) return undefined;
  return busy === 'sending' ? 'floor.receive.off.sending' : 'floor.receive.locked';
}

/**
 * The scans of the unloading screen. A code that is a declared package is recorded on the pallet in
 * hand; any other code, with no pallet in hand, is the label of a pallet to take up. Only one send
 * is on its way at a time and a scan that arrives meanwhile is refused, so none is lost or sent twice.
 * Where recording is off (`offReasonKey`) a scan only finds the declared package.
 */
export function useReceiveScans(input: ScanInput) {
  const { packages, units } = input;
  const display = useScanDisplay();
  const pallet = usePalletInHand();
  const commands = useScanCommands({
    ...input,
    display,
    putDownPallet: pallet.takeAnother,
  });
  const typeRows = input.packageTypes.kind === 'ready' ? input.packageTypes.rows : [];
  const choices = palletTypeChoices(
    input.packageTypes,
    new Set(packages.map((row) => row.typeKey)),
  );
  const offReasonKey = recordingOffReason({
    choices,
    receiptStatus: input.receiptStatus,
    units,
    businessDate: input.businessDate,
    online: input.connection !== 'offline',
  });

  const { setAnsweredCount } = display;
  // A newer read of the units replaces the count the server answered with.
  useEffect(() => setAnsweredCount(undefined), [units, setAnsweredCount]);
  const handleScan = useScanHandler({
    ...input,
    packageTypes: typeRows,
    display,
    pallet,
    commands,
    choices,
    offReasonKey,
  });

  const unitCount = unitsInHand(pallet.inHand, display.answeredCount, units);
  return {
    ...display,
    ...pallet,
    handleScan,
    offReasonKey,
    unitCount,
    sending: commands.sending,
    notice: display.notice ?? commands.notice,
    sendAgain: commands.sendAgain,
    typeChoices:
      pallet.choosingFor === undefined || choices.kind !== 'choices'
        ? undefined
        : { code: pallet.choosingFor, types: choices.types },
    /** Why many packages cannot be scanned in one go now. */
    batchOffKey: batchOffReason(offReasonKey, commands.busy()),
    /** The batch that the camera scans, while it is open. */
    batch: openBatch(input, pallet, display),
    askToClose: () => pallet.setClosing(true),
    keepOpen: () => pallet.setClosing(false),
    closePallet: () => {
      pallet.setClosing(false);
      if (pallet.inHand !== undefined) commands.close(pallet.inHand.code);
    },
  };
}
