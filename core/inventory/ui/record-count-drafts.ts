import { useCallback, useState } from 'react';
import { quantitySchema, type StockCountSheet } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';

export type SheetLine = StockCountSheet['lines'][number];

export type CountQuantityProblem = 'not_a_number' | 'negative';

/** Whether the text is a counted quantity (zero counts). */
export function parseCountedQuantity(text: string, unit: string): CountQuantityProblem | null {
  const trimmed = text.trim();
  if (trimmed === '') {
    return 'not_a_number';
  }
  try {
    const quantity = parseDecimal(trimmed);
    if (quantity.lt(0)) {
      return 'negative';
    }
  } catch {
    return 'not_a_number';
  }
  return quantitySchema.safeParse({ value: trimmed, unit }).success ? null : 'not_a_number';
}

function countedOnServer(line: SheetLine): string | null {
  return line.counted?.value ?? null;
}

export function typedOf(line: SheetLine, drafts: Readonly<Record<string, string>>): string {
  const draft = drafts[line.countLineId];
  if (draft !== undefined) {
    return draft;
  }
  return line.counted?.value ?? '';
}

function lineChanged(line: SheetLine, drafts: Readonly<Record<string, string>>): boolean {
  const draft = drafts[line.countLineId];
  if (draft === undefined) {
    return false;
  }
  const saved = countedOnServer(line);
  return draft !== (saved ?? '');
}

function lineNeedsSavedCount(line: SheetLine): boolean {
  return line.counted === null;
}

export function useCountDrafts(sheet: StockCountSheet) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const changedLines = sheet.lines.filter((line) => lineChanged(line, drafts));
  const linesLeft = sheet.lines.filter((line) => lineNeedsSavedCount(line)).length;

  const quantityOf = useCallback((line: SheetLine) => typedOf(line, drafts), [drafts]);
  const problemOf = useCallback(
    (line: SheetLine) => {
      const draft = drafts[line.countLineId];
      if (draft === undefined) {
        return null;
      }
      return parseCountedQuantity(draft, line.baseUnit);
    },
    [drafts],
  );

  function setQuantity(countLineId: string, text: string) {
    setDrafts({ ...drafts, [countLineId]: text });
  }

  function clearSavedDrafts(countLineIds: readonly string[]) {
    const drop = new Set(countLineIds);
    setDrafts((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !drop.has(key))),
    );
  }

  return {
    drafts,
    changedLines,
    linesLeft,
    quantityOf,
    problemOf,
    setQuantity,
    clearSavedDrafts,
  };
}

export type CountDrafts = ReturnType<typeof useCountDrafts>;
