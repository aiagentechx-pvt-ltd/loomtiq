import {
  palletRefSchema,
  receivedUnitErrors,
  type ReceivedPackages,
  type ReceivedUnits,
} from '@loomtiq/contracts';
import { wordsNotice, type Notice, type WordsNotice } from '../commands/send-failure';
import {
  palletMayHold,
  palletNamed,
  type PalletInHand,
  type PalletTypeChoices,
} from './receive-pallets';
import type { PackageTypeRow } from './receive-read';

type Declared = ReceivedPackages['rows'][number];

/** What one scan means while recording is on. */
export type ScanPlan =
  | { kind: 'record'; pallet: PalletInHand; found: Declared }
  | { kind: 'takeUp'; pallet: PalletInHand }
  | { kind: 'askType'; code: string }
  | { kind: 'refuse'; notice: Notice }
  | { kind: 'notOnDelivery' };

export interface ScanContext {
  /** The declared package the code names, if any. */
  found: Declared | undefined;
  code: string;
  inHand: PalletInHand | undefined;
  units: ReceivedUnits | undefined;
  packageTypes: readonly PackageTypeRow[];
  typeLabels: ReadonlyMap<string, string>;
  choices: PalletTypeChoices;
}

/** A declared package goes on the pallet in hand, or is refused as the server would refuse it. */
export function planPackage(
  found: Declared,
  inHand: PalletInHand | undefined,
  { packageTypes, typeLabels }: Pick<ScanContext, 'packageTypes' | 'typeLabels'>,
): Extract<ScanPlan, { kind: 'record' }> | { kind: 'refuse'; notice: WordsNotice } {
  if (!found.keptInUnits) {
    return {
      kind: 'refuse',
      notice: wordsNotice('floor.receive.itemNotKept', { code: found.packageCode }),
    };
  }
  if (inHand === undefined) {
    return { kind: 'refuse', notice: wordsNotice('floor.receive.palletNeeded') };
  }
  if (palletMayHold(packageTypes, inHand.typeKey, found.typeKey)) {
    return { kind: 'record', pallet: inHand, found };
  }
  const type = typeLabels.get(found.typeKey) ?? found.typeKey;
  return {
    kind: 'refuse',
    notice: wordsNotice('floor.receive.typeNotHeld', { type, pallet: inHand.code }),
  };
}

/**
 * A declared package of an item not kept in handling units is refused, as the server would. Any
 * other declared package goes on the pallet in hand; any other code is a pallet label, unless a
 * pallet is in hand already.
 */
export function planScan({
  found,
  code,
  inHand,
  units,
  packageTypes,
  typeLabels,
  choices,
}: ScanContext): ScanPlan {
  if (found !== undefined) return planPackage(found, inHand, { packageTypes, typeLabels });
  const known = palletNamed(units, code);
  if (known?.closedAt !== undefined && known.closedAt !== null) {
    return {
      kind: 'refuse',
      notice: { kind: 'refusal', message: receivedUnitErrors.palletClosed.message },
    };
  }
  if (known !== undefined)
    return { kind: 'takeUp', pallet: { code: known.code, typeKey: known.typeKey } };
  if (inHand !== undefined || choices.kind !== 'choices') return { kind: 'notOnDelivery' };
  if (!palletRefSchema.shape.code.safeParse(code).success) {
    return { kind: 'refuse', notice: wordsNotice('floor.receive.palletLabelInvalid', { code }) };
  }
  const [only, ...others] = choices.types;
  if (only !== undefined && others.length === 0) {
    return { kind: 'takeUp', pallet: { code, typeKey: only.typeKey } };
  }
  return { kind: 'askType', code };
}
