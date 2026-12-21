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
