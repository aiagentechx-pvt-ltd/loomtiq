import type { WorklistRow } from '@loomtiq/contracts';
import { quantityText } from '@loomtiq/ui/form';
import type { MessageKey, MessageValues } from '@loomtiq/ui/shell';

export interface WorklistCardLine {
  key: MessageKey;
  values: MessageValues;
  /** Secondary text under the first line. */
  muted: boolean;
}

const WHOLE_PERCENT = 100;

/** Whole percent of units finished, for the bar; 0 when the server sends no progress. */
export function inspectionPercent(inspection: WorklistRow['inspection']): number {
  if (inspection === undefined) {
    return 0;
  }
  return Math.min(
    WHOLE_PERCENT,
    Math.floor((inspection.unitsFinished * WHOLE_PERCENT) / inspection.unitsTotal),
  );
}

/** The states whose column does not say where the lot is; the later ones are in inspection. */
const statesWithPlace: readonly WorklistRow['state'][] = ['needs_standard', 'requested', 'ready'];

/** The item, with the supplier on the same line when there is one. */
function itemLine({ item, supplier }: WorklistRow): WorklistCardLine {
  const values = { code: item.code, name: item.name };
  return supplier === null
    ? { key: 'quality.card.item', values, muted: true }
    : {
        key: 'quality.card.itemAndSupplier',
        values: { ...values, supplier: supplier.name },
        muted: true,
      };
}

/** Units finished of units total; the server may not send it, and then the card says so. */
function progressLine(inspection: WorklistRow['inspection']): WorklistCardLine {
  if (inspection === undefined) {
    return { key: 'quality.card.progressNotRecorded', values: {}, muted: true };
  }
  return {
    key: 'quality.card.inspected',
    values: { finished: inspection.unitsFinished, total: inspection.unitsTotal },
    muted: true,
  };
}

/** How far the inspection is, which also counts the units, and who does it. */
function inspectionLines({ inspection, inspector }: WorklistRow): WorklistCardLine[] {
  const progress = progressLine(inspection);
  return inspector
    ? [progress, { key: 'quality.card.inspector', values: { name: inspector.name }, muted: true }]
    : [progress];
}

/** Where the lot is, while its column does not say so, and of how many handling units it is made. */
function lotLines({ state, place, unitCount }: WorklistRow): WorklistCardLine[] {
  const lines: WorklistCardLine[] = [];
  if (place && statesWithPlace.includes(state)) {
    lines.push({
      key: 'quality.place.at',
      values: { code: place.code, name: place.name },
      muted: true,
    });
  }
  if (unitCount !== undefined) {
    lines.push({ key: 'quality.card.units', values: { count: unitCount }, muted: true });
  }
  return lines;
}

/**
 * The card's text lines in reading order, at most four. The first line leads with the standard's
 * label once an inspection has started, and with the kind's word (`kindText`) before; a missing
 * fact is left out.
 */
export function worklistCardLines(row: WorklistRow, kindText: string): WorklistCardLine[] {
  const leadLine: WorklistCardLine = {
    key: 'quality.card.typeOrKindLot',
    values: {
      lead: row.inspectionStandard?.label ?? kindText,
      lot: row.lot.code,
      quantity: quantityText(row.lot.quantity),
    },
    muted: false,
  };
  const stateLines = row.state === 'in_progress' ? inspectionLines(row) : lotLines(row);
  return [leadLine, itemLine(row), ...stateLines];
}
