import { useState } from 'react';
import type { HandlingUnitView, StockLine } from '@loomtiq/contracts';
import { formatPlainDate, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  itemsWithLots,
  unitPickFacts,
  type LoadOrderedStock,
  type PickFacts,
  type PickFactsById,
} from './pick-order';

/** A handling unit as the scan route names it. The web page wires the route; shipping reads no inventory. */
export interface UnitReference {
  handlingUnitId: string;
  code: string;
}

export interface ScannedUnitsOptions {
  /** Null when the scanned text names no handling unit. */
  findUnit: (scanned: string) => Promise<UnitReference | null>;
  loadUnit: (unitId: string) => Promise<HandlingUnitView>;
  /** Left out, the screen shows no expiry. Keep the function the same between renders. */
  loadOrderedStock?: LoadOrderedStock;
}

/** Every stock line that goes out with the unit: its own and those of the units nested in it. */
export function heldLinesOf(unit: HandlingUnitView): StockLine[] {
  return [...unit.contents, ...unit.nestedContents];
}

/** What the pick order at the unit's place says of it; null when there is no order for it. */
async function readUnitPick(
  unit: HandlingUnitView,
  loadOrderedStock: LoadOrderedStock | undefined,
): Promise<PickFacts | null> {
  const { location } = unit;
  if (loadOrderedStock === undefined || location === null) {
    return null;
  }
  const itemIds = itemsWithLots(heldLinesOf(unit));
  return unitPickFacts(
    unit,
    await Promise.all(itemIds.map((itemId) => loadOrderedStock(itemId, location.id))),
  );
}

interface ScannedUnit {
  unit: HandlingUnitView;
  /** Null until its order is read, and when there is none. */
  facts: PickFacts | null;
  hasOrderFailed: boolean;
}

function factsByUnit(scanned: readonly ScannedUnit[]): PickFactsById {
  return new Map(
    scanned.flatMap(({ unit, facts }) => (facts === null ? [] : [[unit.id, facts] as const])),
  );
}

/** The units the clerk scanned onto the dispatch, and what the newest scan left to say. */
export function useScannedUnits({ findUnit, loadUnit, loadOrderedStock }: ScannedUnitsOptions) {
  const t = useMessages();
  const [scanned, setScanned] = useState<readonly ScannedUnit[]>([]);
  const [pendingScan, setPendingScan] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);

  function removeUnit(unitId: string) {
    setScanned((before) => before.filter(({ unit }) => unit.id !== unitId));
  }

  function noteOrder(unitId: string, order: Omit<ScannedUnit, 'unit'>) {
    setScanned((before) =>
      before.map((entry) => (entry.unit.id === unitId ? { ...entry, ...order } : entry)),
    );
  }

  /** Takes a unit with too little life left off again. A failed read leaves it on: the server checks its life too. */
  async function checkLife(unit: HandlingUnitView) {
    try {
      const facts = await readUnitPick(unit, loadOrderedStock);
      if (facts?.belowMinimumLife) {
        removeUnit(unit.id);
        const date = textOrDash(facts.expiryDate && formatPlainDate(facts.expiryDate));
        setScanNote(t('shipping.form.unit.shortLife', { code: unit.code, date }));
        return;
      }
      noteOrder(unit.id, { facts, hasOrderFailed: false });
    } catch {
      noteOrder(unit.id, { facts: null, hasOrderFailed: true });
    }
  }

  async function scan(code: string) {
    setScanNote(null);
    try {
      const reference = await findUnit(code);
      if (reference === null) {
        setScanNote(t('shipping.form.unit.notFound', { code }));
      } else if (scanned.some(({ unit }) => unit.id === reference.handlingUnitId)) {
        setScanNote(t('shipping.form.unit.repeated', { code: reference.code }));
      } else {
        const unit = await loadUnit(reference.handlingUnitId);
        // The unit goes on before its order is read, so a slow read never leaves it off the dispatch.
        setScanned((before) =>
          before.some((entry) => entry.unit.id === unit.id)
            ? before
            : [...before, { unit, facts: null, hasOrderFailed: false }],
        );
        await checkLife(unit);
      }
    } catch {
      setScanNote(t('shipping.form.unit.scanFailed', { code }));
    }
  }

  return {
    units: scanned.map(({ unit }) => unit),
    unitFacts: factsByUnit(scanned),
    hasUnitOrderFailed: scanned.some((entry) => entry.hasOrderFailed),
    pendingScan,
    scanNote,
    scan,
    setPendingScan,
    removeUnit,
  };
}
