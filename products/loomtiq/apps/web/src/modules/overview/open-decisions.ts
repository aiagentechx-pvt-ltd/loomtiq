import type { DeliveryRow, InboundBoardRow, StockCountRow, WorklistRow } from '@loomtiq/contracts';
import { documentName } from '@loomtiq/integration/ui';
import { lotNames } from '@loomtiq/quality/ui';
import { runsAddress } from '../integration/connector-addresses';
import { receivingAddress } from '../purchasing/receiving-address';
import type { Translate } from './measure-tile';

const MS_PER_HOUR = 3_600_000;
const HOURS_PER_DAY = 24;
/** Up to here the age is in hours: "1 d" would hide almost a day. */
const HOURS_SHOWN_MAX = 48;
const PLACES_SEPARATOR = ', ';

/** Something that waits for a person to decide, with the row it was read from. */
export type OpenDecision =
  | { kind: 'lot'; row: WorklistRow }
  | { kind: 'receipt'; row: InboundBoardRow }
  | { kind: 'count'; row: StockCountRow }
  | { kind: 'posting'; row: DeliveryRow };

export type DecisionKind = OpenDecision['kind'];

/** When the wait began, as an instant in UTC. Null when the server does not know it. */
function waitingSinceOf(decision: OpenDecision): string | null {
  switch (decision.kind) {
    case 'lot':
      return decision.row.decisionWaitingSince ?? null;
    case 'receipt':
      return decision.row.reviewStartedAt ?? null;
    case 'count':
      return decision.row.finishedAt ?? null;
    case 'posting':
      // The last attempt stopped it. One that could not be built has no attempt.
      return decision.row.lastAttemptAt ?? decision.row.queuedAt;
  }
}

/** The longest wait first; a decision without an instant comes last. */
export function oldestFirst(decisions: readonly OpenDecision[]): OpenDecision[] {
  const startedAt = (decision: OpenDecision) => {
    const since = waitingSinceOf(decision);
    return since === null ? Number.POSITIVE_INFINITY : Date.parse(since);
  };
  return [...decisions].sort((first, second) => {
    const firstStart = startedAt(first);
    const secondStart = startedAt(second);
    // Two without an instant: infinity less infinity is no number.
    return firstStart === secondStart ? 0 : firstStart - secondStart;
  });
}

/** How long a decision has waited, in whole hours or days. */
export interface Wait {
  amount: number;
  unit: 'hours' | 'days';
}

/** Hours up to two days, then days. Never below zero, also when this computer's clock is behind the server's. */
function waitOf(waitingSince: string, readAt: number): Wait {
  const hours = Math.max(0, Math.floor((readAt - Date.parse(waitingSince)) / MS_PER_HOUR));
  return hours <= HOURS_SHOWN_MAX
    ? { amount: hours, unit: 'hours' }
    : { amount: Math.floor(hours / HOURS_PER_DAY), unit: 'days' };
}

function ageText(t: Translate, { amount, unit }: Wait): string {
  if (unit === 'days') {
    return t('overview.executive.decisions.age.days', { days: amount });
  }
  return amount < 1
    ? t('overview.executive.decisions.age.underOneHour')
    : t('overview.executive.decisions.age.hours', { hours: amount });
}

/** What the person may open beyond the lists themselves. */
export interface DecisionRights {
  canDecideLots: boolean;
  canOpenReceipts: boolean;
}

/** One row of the table, ready to show. */
export interface DecisionText {
  key: string;
  name: string;
  why: string;
  tone: 'warning' | 'error';
  /** How long it has waited. Null when the server does not know since when. */
  age: string | null;
  /** The same wait as a number and its unit, for the export. */
  wait: Wait | null;
  /** Its own page. Null when the person may not open it, or it has none. */
  address: string | null;
}

type DecisionWords = Omit<DecisionText, 'age' | 'wait'>;

function lotText(t: Translate, row: WorklistRow, { canDecideLots }: DecisionRights): DecisionWords {
  return {
    key: row.requestId,
    name:
      row.lots === undefined
        ? t('overview.executive.decisions.lot', { lot: row.lot.code, item: row.item.name })
        : t('overview.executive.decisions.lots', { lots: lotNames(row), item: row.item.name }),
    why: t('quality.state.awaiting_decision'),
    tone: 'warning',
    address: canDecideLots ? `/quality/requests/${encodeURIComponent(row.requestId)}` : null,
  };
}

function receiptText(
  t: Translate,
  row: InboundBoardRow,
  { canOpenReceipts }: DecisionRights,
): DecisionWords {
  const { expectedReceiptId, goodsReceiptId, discrepancyCount } = row;
  const number = row.expectedReceiptNumber ?? row.goodsReceiptNumber;
  return {
    key: `${expectedReceiptId ?? ''}/${goodsReceiptId ?? ''}`,
    name: number ?? t('purchasing.row.unnumbered'),
    why:
      discrepancyCount === 1
        ? t('purchasing.row.discrepancies.one')
        : t('purchasing.row.discrepancies.many', { count: discrepancyCount }),
    tone: 'warning',
    address:
      canOpenReceipts && expectedReceiptId !== null
        ? receivingAddress(expectedReceiptId, goodsReceiptId)
        : null,
  };
}

function countText(t: Translate, row: StockCountRow): DecisionWords {
  const places = row.places.map(({ code }) => code).join(PLACES_SEPARATOR);
  const count = row.varianceLineCount ?? 0;
  return {
    key: row.stockCountId,
    name: t('overview.executive.decisions.count', { number: row.number, places }),
    why:
      count === 1
        ? t('overview.executive.decisions.linesDiffer.one')
        : t('overview.executive.decisions.linesDiffer.other', { count }),
    tone: 'warning',
    address: `/inventory/count/${encodeURIComponent(row.stockCountId)}`,
  };
}

function postingWhy(t: Translate, { status, attemptCount }: DeliveryRow): string {
  if (status === 'held') {
    return t('overview.executive.decisions.onHold');
  }
  return attemptCount === 0
    ? t('overview.executive.decisions.failed')
    : t('overview.executive.decisions.failedTries', { tries: attemptCount });
}

function postingText(t: Translate, row: DeliveryRow): DecisionWords {
  return {
    key: row.deliveryId,
    name: documentName(row, t),
    why: postingWhy(t, row),
    tone: row.status === 'held' ? 'warning' : 'error',
    address: runsAddress(row.connection.id),
  };
}

function wordsOf(t: Translate, decision: OpenDecision, rights: DecisionRights): DecisionWords {
  switch (decision.kind) {
    case 'lot':
      return lotText(t, decision.row, rights);
    case 'receipt':
      return receiptText(t, decision.row, rights);
    case 'count':
      return countText(t, decision.row);
    case 'posting':
      return postingText(t, decision.row);
  }
}

/** The decisions as rows of the table. `readAt` is when they were read, to tell the ages from. */
export function decisionTexts(
  t: Translate,
  { oldest, readAt }: { oldest: readonly OpenDecision[]; readAt: number },
  rights: DecisionRights,
): DecisionText[] {
  return oldest.map((decision) => {
    const waitingSince = waitingSinceOf(decision);
    const wait = waitingSince === null ? null : waitOf(waitingSince, readAt);
    const age = wait === null ? null : ageText(t, wait);
    return { ...wordsOf(t, decision, rights), age, wait };
  });
}
