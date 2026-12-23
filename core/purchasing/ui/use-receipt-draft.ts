import { useState } from 'react';
import type { OpenOrderLine } from '@loomtiq/contracts';
import { blankPackage, type ChosenLine, type PackageDraft } from './declared-packages-logic';
import {
  blankReceiptHeader,
  prefilledQuantity,
  type ReceiptHeader,
} from './new-expected-receipt-logic';

/** What the clerk entered for a chosen order line. */
export type LineEntry = Omit<ChosenLine, 'line'>;

/** The entry of each chosen order line, by the order line's id. A line without one is not chosen. */
type LineEntries = Readonly<Record<string, LineEntry>>;

/**
 * What the clerk has typed. A changed supplier starts with no line chosen, and a line that is left
 * out loses its packages. Every change calls `onEdit`, so the answers to an earlier press go away.
 */
export function useReceiptDraft(onEdit: () => void) {
  const [header, setHeader] = useState<ReceiptHeader>(blankReceiptHeader);
  const [entries, setEntries] = useState<LineEntries>({});
  const [weightUnitCode, setWeightUnitCode] = useState('');

  function changeEntry(line: OpenOrderLine, change: (entry: LineEntry) => LineEntry) {
    onEdit();
    setEntries((before) => {
      const entry = before[line.purchaseOrderLineId] ?? { typed: '', packages: [] };
      return { ...before, [line.purchaseOrderLineId]: change(entry) };
    });
  }

  function changePackages(
    line: OpenOrderLine,
    change: (packages: readonly PackageDraft[]) => readonly PackageDraft[],
  ) {
    changeEntry(line, (entry) => ({ ...entry, packages: change(entry.packages) }));
  }

  return {
    header,
    entries,
    /** Empty until the clerk picks one; the first unit counts until then. */
    weightUnitCode,
    changeHeader: (edit: Partial<ReceiptHeader>) => {
      onEdit();
      setHeader((before) => ({ ...before, ...edit }));
      if (edit.supplierId !== undefined) {
        setEntries({});
      }
    },
    changeWeightUnit: (code: string) => {
      onEdit();
      setWeightUnitCode(code);
    },
    changeQuantity: (line: OpenOrderLine, typed: string) => {
      changeEntry(line, (entry) => ({ ...entry, typed }));
    },
    choose: (line: OpenOrderLine) => {
      changeEntry(line, () => ({ typed: prefilledQuantity(line), packages: [] }));
    },
    leaveOut: (line: OpenOrderLine) => {
      onEdit();
      setEntries((before) =>
        Object.fromEntries(
          Object.entries(before).filter(([lineId]) => lineId !== line.purchaseOrderLineId),
        ),
      );
    },
    addPackage: (line: OpenOrderLine) => {
      changePackages(line, (packages) => [...packages, blankPackage()]);
    },
    changePackage: (line: OpenOrderLine, changed: PackageDraft) => {
      changePackages(line, (packages) =>
        packages.map((draft) => (draft.key === changed.key ? changed : draft)),
      );
    },
    removePackage: (line: OpenOrderLine, key: string) => {
      changePackages(line, (packages) => packages.filter((draft) => draft.key !== key));
    },
  };
}
