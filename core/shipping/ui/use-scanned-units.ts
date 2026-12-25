import { useRef, useState } from 'react';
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

/** The units on the dispatch. The ids are also kept apart, so that scans that overlap see the units as they are now. */
function useUnitList() {
  const [scanned, setScanned] = useState<readonly ScannedUnit[]>([]);
  const unitIds = useRef(new Set<string>());
  return {
    scanned,
    has: (unitId: string) => unitIds.current.has(unitId),
    add: (unit: HandlingUnitView) => {
      unitIds.current.add(unit.id);
      setScanned((before) => [...before, { unit, facts: null, hasOrderFailed: false }]);
    },
    remove: (unitId: string) => {
      unitIds.current.delete(unitId);
      setScanned((before) => before.filter(({ unit }) => unit.id !== unitId));
    },
    noteOrder: (unitId: string, order: Omit<ScannedUnit, 'unit'>) => {
      setScanned((before) =>
        before.map((entry) => (entry.unit.id === unitId ? { ...entry, ...order } : entry)),
      );
    },
  };
}

/** The units the clerk scanned onto the dispatch, and what the newest scans left to say. */
export function useScannedUnits({ findUnit, loadUnit, loadOrderedStock }: ScannedUnitsOptions) {
  const t = useMessages();
  const list = useUnitList();
  const [pendingScan, setPendingScan] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);
  // Apart from the scan note: a unit is taken off after the next scan may have started.
  const [takenOffNotes, setTakenOffNotes] = useState<readonly string[]>([]);

  /** Takes a unit with too little life left off again. A failed read leaves it on: the server checks its life too. */
  async function checkLife(unit: HandlingUnitView) {
    try {
      const facts = await readUnitPick(unit, loadOrderedStock);
      if (facts?.belowMinimumLife) {
        list.remove(unit.id);
        const date = textOrDash(facts.expiryDate && formatPlainDate(facts.expiryDate));
        const note = t('shipping.form.unit.shortLife', { code: unit.code, date });
        setTakenOffNotes((before) => [...before, note]);
        return;
      }
      list.noteOrder(unit.id, { facts, hasOrderFailed: false });
    } catch {
      list.noteOrder(unit.id, { facts: null, hasOrderFailed: true });
    }
  }

  async function scan(code: string) {
    setScanNote(null);
    setTakenOffNotes([]);
    try {
      const reference = await findUnit(code);
      if (reference === null) {
        setScanNote(t('shipping.form.unit.notFound', { code }));
        return;
      }
      const unit = list.has(reference.handlingUnitId)
        ? null
        : await loadUnit(reference.handlingUnitId);
      if (unit === null || list.has(unit.id)) {
        setScanNote(t('shipping.form.unit.repeated', { code: reference.code }));
        return;
      }
      // The unit goes on before its order is read, so a slow read never leaves it off the dispatch.
      list.add(unit);
      await checkLife(unit);
    } catch {
      setScanNote(t('shipping.form.unit.scanFailed', { code }));
    }
  }

  const notes = [...takenOffNotes, ...(scanNote === null ? [] : [scanNote])];
  return {
    units: list.scanned.map(({ unit }) => unit),
    unitFacts: factsByUnit(list.scanned),
    hasUnitOrderFailed: list.scanned.some((entry) => entry.hasOrderFailed),
    pendingScan,
    scanNote: notes.length === 0 ? null : notes.join(' '),
    scan,
    setPendingScan,
    removeUnit: list.remove,
  };
}
