import { shelfLifeErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isExpired } from '../domain/lot-expiry';
import { findLots } from '../infra/lot-repository';
import { todayAfterDatedLot } from './branch-today';
import { DEFAULT_LINES_FIELD } from './inbound-lots';
import { refuseWith } from './line-support';
import type { MoveLineDraft } from './move-stock';
import type { InventoryPorts } from './ports';
import type { PostingLookups } from './posting-lookups';

/** How a refusal names stock. */
export interface RefusalName {
  readonly field: string;
  /** The unit a command line names, when it moves whole units: the message then starts with it. */
  readonly unitCode?: string;
}

/** Stock a posting uses up. */
interface UsedStock extends RefusalName {
  readonly lotId: string | null;
}

interface UseContext {
  readonly branchId: string;
  readonly ports: Pick<InventoryPorts, 'branchToday'>;
}

/**
 * Refuses the first stock past its expiry date (ADR-0038 D6), judged on the branch's date and never
 * on the business date the client sends. The lots are read in one statement; stock without a lot
 * costs none, and the date is asked for only when a lot has an expiry date.
 */
export async function refuseExpiredStock(
  session: { readonly tx: AppDatabase },
  context: UseContext,
  used: readonly UsedStock[],
): Promise<void> {
  const lotIds = new Set(used.flatMap(({ lotId }) => lotId ?? []));
  const lots = await findLots(session.tx, [...lotIds]);
  const today = await todayAfterDatedLot(session, context.ports, {
    branchId: context.branchId,
    hasDatedLot: [...lots.values()].some((lot) => lot.expiryDate !== null),
  });
  if (today === null) {
    return;
  }
  for (const { field, lotId, unitCode } of used) {
    const lot = lotId === null ? undefined : lots.get(lotId);
    if (lot && isExpired(lot.expiryDate, today)) {
      const stockName = unitCode === undefined ? lot.code : `${unitCode}, ${lot.code}`;
      // The issue screen reads the lot and the date from this text (ui/expired-lot-words.ts).
      refuseWith(shelfLifeErrors.stockExpired, field, `${stockName}, ${lot.expiryDate}`);
    }
  }
}

/** An inbound line names no stock, so a refusal of expired stock names its lot's expiry date. */
export function namedByLot<Draft>(drafts: readonly Draft[], linesField = DEFAULT_LINES_FIELD) {
  return drafts.map((draft, index) => ({
    field: `${linesField}.${index}.lot.expiryDate`,
    draft,
  }));
}

/** Putting stock onto a production place uses it, whether it is issued, transferred, opened or made there. */
export async function refuseExpiredIntoProduction(
  session: { readonly tx: AppDatabase },
  context: UseContext,
  move: {
    readonly lookups: PostingLookups;
    readonly drafts: readonly (RefusalName & {
      readonly draft: Pick<MoveLineDraft, 'toDimensions'>;
    })[];
  },
): Promise<void> {
  const used = move.drafts
    .filter(
      ({ draft }) =>
        move.lookups.location(draft.toDimensions.locationId)?.locationType === 'production',
    )
    .map(({ draft, ...refusalName }) => ({ ...refusalName, lotId: draft.toDimensions.lotId }));
  await refuseExpiredStock(session, context, used);
}
