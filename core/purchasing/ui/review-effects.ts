import type { GoodsReceiptDetail, GoodsReceiptLine, Quantity } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { sumByUnit } from './receiving-review-figures';
import type { WaitingFigures } from './waiting-panel';

/** The parts of confirming a goods receipt, in the order the page lists them. */
type EffectKey =
  | 'number'
  | 'posting'
  | 'inspection'
  | 'waiting'
  | 'stillExpected'
  | 'claim'
  | 'connectedSystem'
  | 'supplierPortal'
  | 'putAway';

/**
 * `onConfirm` happens when the receipt is confirmed, `done` already did, `notSetUp` has no part of
 * the product behind it yet, and `nothing` is a posting with nothing to post.
 */
export type EffectState = 'onConfirm' | 'done' | 'notSetUp' | 'nothing';

export interface Effect {
  key: EffectKey;
  state: EffectState;
  /** What the row says is posted or stays expected; empty for every other row and when nothing is posted. */
  quantities: Quantity[];
  /** The issued number, on the number row once it is issued. */
  number: string | null;
}

/** What the effects read from the saved draft. */
export type EffectDraft = Pick<GoodsReceiptDetail, 'status' | 'number' | 'movementId'> & {
  lines: readonly Pick<GoodsReceiptLine, 'acceptedQuantity'>[];
};

const ZERO = '0';

const slotKeys: readonly EffectKey[] = ['claim', 'connectedSystem', 'supplierPortal', 'putAway'];

function effect(key: EffectKey, state: EffectState, rest: Partial<Effect> = {}): Effect {
  return { key, state, quantities: [], number: null, ...rest };
}

function postingEffect(draft: EffectDraft): Effect {
  const accepted = sumByUnit(draft.lines.map((line) => line.acceptedQuantity)).filter(
    (total) => compareDecimal(total.value, ZERO) > 0,
  );
  const confirmed = draft.status === 'confirmed';
  if (accepted.length === 0 || (confirmed && draft.movementId === null)) {
    return effect('posting', 'nothing');
  }
  return effect('posting', confirmed ? 'done' : 'onConfirm', { quantities: accepted });
}

function waitingEffect(waiting: WaitingFigures): Effect | null {
  if (waiting.kind === 'charge') return effect('waiting', 'done');
  if (waiting.kind === 'status' && waiting.status.terms !== null) {
    return effect('waiting', 'onConfirm');
  }
  return null;
}

/**
 * What confirming does, read from the draft the server saved. The posting is Done only when the
 * saved receipt carries the stock movement it made; the waiting charge row shows only when the
 * delivery has a gate visit with terms. `keptOpen` is what the decisions on the page keep expected.
 */
export function confirmEffects(
  draft: EffectDraft,
  waiting: WaitingFigures,
  keptOpen: readonly Quantity[] = [],
): Effect[] {
  const issued = draft.status === 'confirmed' && draft.number !== null;
  const rows = [
    effect('number', issued ? 'done' : 'onConfirm', { number: draft.number }),
    postingEffect(draft),
    effect('inspection', draft.status === 'confirmed' ? 'done' : 'onConfirm'),
    waitingEffect(waiting),
    keptOpen.length === 0
      ? null
      : effect('stillExpected', draft.status === 'confirmed' ? 'done' : 'onConfirm', {
          quantities: sumByUnit(keptOpen),
        }),
    ...slotKeys.map((key) => effect(key, 'notSetUp')),
  ];
  return rows.filter((row) => row !== null);
}
