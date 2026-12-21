import type { ReceivedPackages, ReceivedUnits } from '@loomtiq/contracts';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import type { MessageKey } from '@loomtiq/i18n';
import { wordsNotice } from '../commands/send-failure';
import { declaredPackageFor } from './receive-packages';
import type { PalletTypeChoices } from './receive-pallets';
import type { PackageTypeRow } from './receive-read';
import { planScan, type ScanPlan } from './receive-scan-plan';
import type { usePalletInHand } from './use-pallet-in-hand';
import type { useScanCommands } from './use-scan-commands';
import type { useScanDisplay } from './use-scan-display';

interface HandlerInput {
  packages: readonly ReceivedPackages['rows'][number][];
  packageTypes: readonly PackageTypeRow[];
  typeLabels: ReadonlyMap<string, string>;
  units: ReceivedUnits | undefined;
  choices: PalletTypeChoices;
  /** Why recording is off: a scan then only finds the declared package, and is refused with a pallet in hand. */
  offReasonKey: MessageKey | undefined;
  display: ReturnType<typeof useScanDisplay>;
  pallet: ReturnType<typeof usePalletInHand>;
  commands: ReturnType<typeof useScanCommands>;
}

/** Does what the plan says: the vibration, the notice, and the pallet or the send it asks for. */
function carryOut(plan: ScanPlan, { display, pallet, commands }: HandlerInput, code: string) {
  if (plan.kind === 'refuse') display.refuse(plan.notice);
  else if (plan.kind === 'notOnDelivery') {
    scanRefused();
    display.showNotOnDelivery(code);
  } else scanAccepted();
  if (plan.kind === 'takeUp') pallet.takeUp(plan.pallet);
  if (plan.kind === 'askType') pallet.setChoosingFor(plan.code);
  if (plan.kind === 'record') commands.record(plan.pallet, plan.found);
}

/**
 * What a scan does. One send is on its way at a time, so a scan that arrives while one is being sent,
 * or has no answer yet, is refused and changes nothing on screen, whether recording is off or not.
 * With recording off, a scan only finds the declared package, and with a pallet in hand it is refused.
 */
export function useScanHandler(input: HandlerInput) {
  const { display, pallet, commands, packages, offReasonKey } = input;
  return (code: string) => {
    const found = declaredPackageFor(packages, code);
    const busy = commands.busy();
    if (busy !== undefined) {
      const key = busy === 'sending' ? 'floor.receive.off.sending' : 'floor.receive.locked';
      display.refuse(wordsNotice(key));
      return;
    }
    display.begin(code, found);
    commands.clearNotice();
    pallet.setClosing(false);
    if (offReasonKey !== undefined) {
      if (found === undefined) display.showNotOnDelivery(code);
      if (found === undefined) scanRefused();
      else if (pallet.inHand !== undefined) display.refuse(wordsNotice(offReasonKey));
      else scanAccepted();
      return;
    }
    carryOut(planScan({ ...input, found, code: code.trim(), inHand: pallet.inHand }), input, code);
  };
}
