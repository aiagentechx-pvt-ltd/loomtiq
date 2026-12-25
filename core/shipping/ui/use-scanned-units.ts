import { useState } from 'react';
import type { HandlingUnitView, StockLine } from '@loomtiq/contracts';
import { formatPlainDate, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { itemsWithLots, unitPickFacts, type LoadOrderedStock, type PickFacts } from './pick-order';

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

/** The units the clerk scanned onto the dispatch, and what the newest scan left to say. */
export function useScannedUnits({ findUnit, loadUnit, loadOrderedStock }: ScannedUnitsOptions) {
  const t = useMessages();
  const [units, setUnits] = useState<readonly HandlingUnitView[]>([]);
  const [unitPicks, setUnitPicks] = useState<Readonly<Record<string, PickFacts>>>({});
  const [pendingScan, setPendingScan] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [hasOrderFailed, setHasOrderFailed] = useState(false);

  async function unitPickOf(unit: HandlingUnitView): Promise<PickFacts | null> {
    try {
      const pick = await readUnitPick(unit, loadOrderedStock);
      setHasOrderFailed(false);
      return pick;
    } catch {
      // The unit still goes on: the server judges its life again when the dispatch is made.
      setHasOrderFailed(true);
      return null;
    }
  }

  async function add(unit: HandlingUnitView) {
    const pick = await unitPickOf(unit);
    if (pick?.belowMinimumLife) {
      const date = pick.expiryDate === null ? textOrDash(null) : formatPlainDate(pick.expiryDate);
      setScanNote(t('shipping.form.unit.shortLife', { code: unit.code, date }));
      return;
    }
    if (pick !== null) {
      setUnitPicks((before) => ({ ...before, [unit.id]: pick }));
    }
    setUnits((before) => [...before, unit]);
  }

  async function scan(code: string) {
    setScanNote(null);
    try {
      const reference = await findUnit(code);
      if (reference === null) {
        setScanNote(t('shipping.form.unit.notFound', { code }));
      } else if (units.some((unit) => unit.id === reference.handlingUnitId)) {
        setScanNote(t('shipping.form.unit.repeated', { code: reference.code }));
      } else {
        await add(await loadUnit(reference.handlingUnitId));
      }
    } catch {
      setScanNote(t('shipping.form.unit.scanFailed', { code }));
    }
  }

  return {
    units,
    unitPicks,
    pendingScan,
    scanNote,
    hasOrderFailed,
    scan,
    setPendingScan,
    removeUnit: (unitId: string) => {
      setUnits((before) => before.filter((unit) => unit.id !== unitId));
    },
  };
}
