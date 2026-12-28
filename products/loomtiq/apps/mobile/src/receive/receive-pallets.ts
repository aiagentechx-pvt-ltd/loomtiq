import type { ReceivedPallet, ReceivedUnits } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { BusinessDateLoad } from '../putaway/putaway-queue';
import type { PackageTypeRow, PackageTypesLoad } from './receive-read';

/** The pallet the worker is filling: the code on its label and its package type. */
export interface PalletInHand {
  code: string;
  typeKey: string;
}

/** What a new pallet may be: the pack's types that may hold a package type of this delivery. */
export type PalletTypeChoices =
  { kind: 'off'; reasonKey: MessageKey } | { kind: 'choices'; types: readonly PackageTypeRow[] };

/**
 * The types a new pallet can be, once the types are read. A pack that does not say what its types may hold (no `mayContain`
 * on any) cannot tell a pallet from a roll, so recording is off rather than guessing.
 */
export function palletTypeChoices(
  load: PackageTypesLoad,
  declaredTypeKeys: ReadonlySet<string>,
): PalletTypeChoices {
  if (load.kind === 'loading') return { kind: 'off', reasonKey: 'floor.receive.off.typesLoading' };
  if (load.kind === 'failed') return { kind: 'off', reasonKey: 'floor.receive.off.typesFailed' };
  const types = load.rows;
  if (types.every((type) => type.mayContain === undefined)) {
    return { kind: 'off', reasonKey: 'floor.receive.off.hostSilent' };
  }
  const holding = types.filter((type) =>
    (type.mayContain ?? []).some((held) => declaredTypeKeys.has(held)),
  );
  if (holding.length === 0) return { kind: 'off', reasonKey: 'floor.receive.off.noPalletType' };
  return { kind: 'choices', types: holding };
}

/** Whether a pallet of this type may hold a package of that type, as the pack says. */
export function palletMayHold(
  types: readonly PackageTypeRow[],
  palletTypeKey: string,
  packageTypeKey: string,
): boolean {
  const pallet = types.find((type) => type.typeKey === palletTypeKey);
  return pallet?.mayContain?.includes(packageTypeKey) ?? false;
}

/** Two pallet labels name one pallet when they differ only in case and outer spaces. */
export const sameLabel = (stored: string, scanned: string) =>
  stored.trim().toLowerCase() === scanned.trim().toLowerCase();

/** The pallet of this receipt that a scanned label names, ignoring case and outer spaces. */
export function palletNamed(
  units: ReceivedUnits | undefined,
  scannedCode: string,
): ReceivedPallet | undefined {
  return units?.pallets.find((pallet) => sameLabel(pallet.code, scannedCode));
}

/** How many units the pallet holds, as the receipt was last read; none before its first unit. */
export function unitsOnPallet(units: ReceivedUnits | undefined, palletCode: string): number {
  return palletNamed(units, palletCode)?.unitCount ?? 0;
}

const READ_FAILURES: ReadonlySet<MessageKey> = new Set([
  'floor.receive.off.dateFailed',
  'floor.receive.off.unitsUnread',
  'floor.receive.off.typesFailed',
]);

/** Whether this reason for recording being off is a read that failed, so reading again may lift it. */
export const isReadFailure = (reasonKey: MessageKey | undefined): boolean =>
  reasonKey !== undefined && READ_FAILURES.has(reasonKey);

/** Why nothing is recorded with the branch date as it was read. */
export const DATE_REASONS = {
  loading: 'floor.receive.off.dateLoading',
  failed: 'floor.receive.off.dateFailed',
  none: 'floor.receive.off.noBranchDate',
} as const satisfies Record<Exclude<BusinessDateLoad['kind'], 'date'>, MessageKey>;

interface RecordingState {
  choices: PalletTypeChoices;
  receiptStatus: string;
  units: ReceivedUnits | undefined;
  businessDate: BusinessDateLoad;
  online: boolean;
}

/** Why recording is off, or nothing when a scan may be recorded. */
export function recordingOffReason({
  choices,
  receiptStatus,
  units,
  businessDate,
  online,
}: RecordingState): MessageKey | undefined {
  if (choices.kind === 'off') return choices.reasonKey;
  if (receiptStatus !== 'draft') return 'floor.receive.off.notDraft';
  if (units === undefined) return 'floor.receive.off.unitsUnread';
  if (businessDate.kind !== 'date') return DATE_REASONS[businessDate.kind];
  return online ? undefined : 'floor.off.needsNetwork';
}
