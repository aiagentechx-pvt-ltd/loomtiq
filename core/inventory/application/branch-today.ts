import type { CommandSession } from '@loomtiq/write';
import type { InventoryPorts } from './ports';

/** Asks for the branch's date today. Each call is a statement, so ask only when a lot needs it. */
export type ReadToday = () => Promise<string>;

/** Asks in the posting's own transaction. */
export function todayReaderOf(
  session: Pick<CommandSession<unknown>, 'tx'>,
  context: { readonly branchId: string; readonly ports: Pick<InventoryPorts, 'branchToday'> },
): ReadToday {
  return () => context.ports.branchToday(session.tx, context.branchId);
}

/**
 * The branch's date today, to judge a lot's life on, or null when no lot of the posting has an
 * expiry date. A posting without one then sends no statement more than it needs.
 */
export async function todayAfterDatedLot(
  session: Pick<CommandSession<unknown>, 'tx'>,
  ports: Pick<InventoryPorts, 'branchToday'>,
  posting: { readonly branchId: string; readonly hasDatedLot: boolean },
): Promise<string | null> {
  if (!posting.hasDatedLot) {
    return null;
  }
  return ports.branchToday(session.tx, posting.branchId);
}
