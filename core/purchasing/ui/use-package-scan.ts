import { useState } from 'react';
import type { ReceivedPackageRow } from './package-weight-row';

export type ScanOutcome =
  { kind: 'found'; row: ReceivedPackageRow } | { kind: 'unknown'; code: string };

export interface PackageScan {
  /** The package the last good scan found. An unknown code leaves it as it was. */
  highlightedId: string | null;
  /** Changes on every good scan, so scanning the same package again moves focus again. */
  focusSignal: number;
  outcome: ScanOutcome | null;
  scan: (code: string) => void;
}

/** Finds the scanned label among the receipt's packages, ignoring case. */
export function usePackageScan(
  rows: readonly ReceivedPackageRow[],
  onFound: () => void,
): PackageScan {
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);

  function scan(code: string) {
    const wanted = code.trim().toLowerCase();
    const row = rows.find((candidate) => candidate.packageCode.toLowerCase() === wanted);
    if (!row) {
      setOutcome({ kind: 'unknown', code });
      return;
    }
    setHighlightedId(row.packageId);
    setFocusSignal((signal) => signal + 1);
    setOutcome({ kind: 'found', row });
    onFound();
  }

  return { highlightedId, focusSignal, outcome, scan };
}
