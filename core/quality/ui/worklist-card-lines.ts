import type { WorklistRow } from '@loomtiq/contracts';
import { quantityText } from '@loomtiq/ui/form';
import type { MessageKey, MessageValues } from '@loomtiq/ui/shell';
import { lotNames } from './lot-names';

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

/**
 * The states before an inspection starts, when the place helps to find the lot. Later cards leave it
 * out to stay within four lines; the decision page still shows it.
 */
const statesWithPlace: readonly WorklistRow['state'][] = ['needs_standard', 'requested', 'ready'];

/** The item, with the supplier on the same line when there is one. */
function itemLine({ item, supplier }: WorklistRow): WorklistCardLine {
  const values = { code: item.code, name: item.name };
  if (supplier === null) {
    return { key: 'quality.card.item', values, muted: true };
  }
  return {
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

/** Progress, then the inspector. No handling-unit line: the progress already gives the total. */
function inspectionLines({ inspection, inspector }: WorklistRow): WorklistCardLine[] {
  const progress = progressLine(inspection);
  return inspector
    ? [progress, { key: 'quality.card.inspector', values: { name: inspector.name }, muted: true }]
    : [progress];
}

/** The place before an inspection starts, then the handling-unit count. */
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

/** Who the request is given to. An In progress card already names its inspector. */
function assigneeLines({ state, assignee, inspector }: WorklistRow): WorklistCardLine[] {
  if (!assignee || (state === 'in_progress' && inspector !== null)) {
    return [];
  }
  return [{ key: 'quality.card.assignee', values: { name: assignee.name }, muted: true }];
}

/**
 * The card's text lines in reading order: at most four, one more when the request is given to a
 * person, and one more in a further round. The first line leads with the standard's
 * label once an inspection has started, and with the kind's word (`kindText`) before; a missing
 * fact is left out. `followedNumber` names the request a further round follows.
 */
export function worklistCardLines(
  row: WorklistRow,
  kindText: string,
  followedNumber: string | null = null,
): WorklistCardLine[] {
  const leadLine: WorklistCardLine = {
    key: 'quality.card.typeOrKindLot',
    values: {
      lead: row.inspectionStandard?.label ?? kindText,
      lot: lotNames(row),
      quantity: quantityText(row.lot.quantity),
    },
    muted: false,
  };
  const stateLines = row.state === 'in_progress' ? inspectionLines(row) : lotLines(row);
  const followedLine: WorklistCardLine[] =
    followedNumber === null
      ? []
      : [
          {
            key: 'quality.worklist.round.follows',
            values: { number: followedNumber },
            muted: true,
          },
        ];
  return [leadLine, itemLine(row), ...stateLines, ...assigneeLines(row), ...followedLine];
}
