import { useEffect } from 'react';
import type { ReceivedPackages, ReceivedUnits } from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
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
    askToClose: () => pallet.setClosing(true),
    keepOpen: () => pallet.setClosing(false),
    closePallet: () => {
      pallet.setClosing(false);
      if (pallet.inHand !== undefined) commands.close(pallet.inHand.code);
    },
  };
}
