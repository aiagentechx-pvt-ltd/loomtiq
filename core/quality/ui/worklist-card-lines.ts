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

/**
 * The card's text lines in reading order. The first line leads with the standard's label once an
 * inspection has started, and with the kind's word (`kindText`) before; a missing fact is left out.
 */
export function worklistCardLines(row: WorklistRow, kindText: string): WorklistCardLine[] {
  const lines: WorklistCardLine[] = [
    {
      key: 'quality.card.typeOrKindLot',
      values: {
        lead: row.inspectionStandard?.label ?? kindText,
        lot: row.lot.code,
        quantity: quantityText(row.lot.quantity),
      },
      muted: false,
    },
    {
      key: 'quality.card.item',
      values: { code: row.item.code, name: row.item.name },
      muted: true,
    },
  ];
  if (row.supplier !== null) {
    lines.push({ key: 'quality.card.supplier', values: { name: row.supplier.name }, muted: true });
  }
  if (row.place) {
    lines.push({
      key: 'quality.place.at',
      values: { code: row.place.code, name: row.place.name },
      muted: true,
    });
  }
  if (row.unitCount !== undefined) {
    lines.push({ key: 'quality.card.units', values: { count: row.unitCount }, muted: true });
  }
  if (row.state === 'in_progress') {
    if (row.inspector) {
      lines.push({
        key: 'quality.card.inspector',
        values: { name: row.inspector.name },
        muted: true,
      });
    }
    lines.push(progressLine(row.inspection));
  }
  return lines;
}
