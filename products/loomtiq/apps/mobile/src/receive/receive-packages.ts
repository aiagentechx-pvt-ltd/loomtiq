import type { ReceivedPackages } from '@loomtiq/contracts';

type DeclaredPackage = ReceivedPackages['rows'][number];

/** One package type: the units received of it against the packages declared. */
export interface TypeProgress {
  typeKey: string;
  /** The pack's name for the type, or the key itself when the pack does not name it. */
  label: string;
  received: number;
  declared: number;
}

function countByType(rows: readonly { typeKey: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { typeKey } of rows) counts.set(typeKey, (counts.get(typeKey) ?? 0) + 1);
  return counts;
}

/**
 * Per package type, the units received against the packages declared: the declared types first, in
 * the order they are declared, then a type that was received and never declared (its own line, with
 * 0 declared). Every received unit counts, one nobody declared included. Counts, not quantities.
 */
export function progressByType(
  receivedUnits: readonly { typeKey: string }[],
  declared: readonly { typeKey: string }[],
  typeLabels: ReadonlyMap<string, string>,
): TypeProgress[] {
  const receivedByType = countByType(receivedUnits);
  const declaredByType = countByType(declared);
  const typeKeys = new Set([...declaredByType.keys(), ...receivedByType.keys()]);
  return [...typeKeys].map((typeKey) => ({
    typeKey,
    label: typeLabels.get(typeKey) ?? typeKey,
    received: receivedByType.get(typeKey) ?? 0,
    declared: declaredByType.get(typeKey) ?? 0,
  }));
}

/** How many package names the notice gives before it counts the rest. */
const NAMES_SHOWN = 3;

/** The packages of an item that is not kept in handling units: their scans are not recorded. */
export function packagesNotKeptInUnits(declared: readonly DeclaredPackage[]): DeclaredPackage[] {
  return declared.filter((row) => !row.keptInUnits);
}

/** The packages of items kept in handling units: the only ones a unit is ever received for. */
export function packagesKeptInUnits(declared: readonly DeclaredPackage[]): DeclaredPackage[] {
  return declared.filter((row) => row.keptInUnits);
}

/** What a person knows a package by: the supplier's label, else the package code. */
function packageName(row: DeclaredPackage): string {
  return row.label.trim() === '' ? row.packageCode : row.label;
}

/** The first few names, and how many more there are when the rest are left out. */
export function namesShown(rows: readonly DeclaredPackage[]): { names: string; more: number } {
  return {
    names: rows.slice(0, NAMES_SHOWN).map(packageName).join(', '),
    more: Math.max(0, rows.length - NAMES_SHOWN),
  };
}

const sameCode = (stored: string, scanned: string) => stored.trim().toLowerCase() === scanned;

/**
 * The declared package a scanned code names: the package code first, then the supplier's package
 * number, ignoring case and outer spaces as the server does for codes. A GS1 string is not read here.
 */
export function declaredPackageFor(
  declared: readonly DeclaredPackage[],
  scannedCode: string,
): DeclaredPackage | undefined {
  const code = scannedCode.trim().toLowerCase();
  if (code === '') return undefined;
  return (
    declared.find((row) => sameCode(row.packageCode, code)) ??
    declared.find((row) => sameCode(row.label, code))
  );
}

/** The supplier's values for a package as one line: quantity, declared gross weight and lot. */
export function supplierValuesText(
  row: DeclaredPackage,
  lotText: (lotCode: string) => string,
): string {
  const parts = [
    `${row.quantity.value} ${row.quantity.unit}`,
    row.declaredGrossWeight === null
      ? null
      : `${row.declaredGrossWeight.value} ${row.declaredGrossWeight.unit}`,
    row.lotCode === null ? null : lotText(row.lotCode),
  ];
  return parts.filter((part) => part !== null).join(' · ');
}
