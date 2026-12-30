import { useCallback, useState } from 'react';
import {
  gatePassRegisterPaths,
  gatePassRegisterSchema,
  inventoryReadLimits,
  workingContextSchema,
  type GatePassRegisterRow,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useRead } from '../lookup/use-read';
import { AUTH_CONTEXT_PATH } from '../putaway/putaway-queue';
import { isTodayAtBranch } from './pass-words';

/** One page of the newest passes is read for the list. An older one is opened with a scan. */
const REGISTER_PATH = `${gatePassRegisterPaths.register}?pageSize=${inventoryReadLimits.pageSizeMax}`;

export const passTabs = ['inbound', 'outbound', 'doneToday'] as const;
export type PassTab = (typeof passTabs)[number];

/** The vehicles on site first, the longest waiting at the top, then the passes still expected. */
function openFirst(rows: readonly GatePassRegisterRow[]): GatePassRegisterRow[] {
  const onSite = rows.filter(({ state }) => state === 'on_site');
  onSite.sort((one, other) => String(one.gateInAt).localeCompare(String(other.gateInAt)));
  return [...onSite, ...rows.filter(({ state }) => state === 'issued')];
}

/** The passes of each tab. A cancelled pass is in none: no vehicle comes with it. */
export function passesByTab(
  rows: readonly GatePassRegisterRow[],
  now: Date,
  timeZone: string | null | undefined,
): Record<PassTab, readonly GatePassRegisterRow[]> {
  return {
    inbound: openFirst(rows.filter(({ direction }) => direction === 'inbound')),
    outbound: openFirst(rows.filter(({ direction }) => direction === 'outbound')),
    doneToday: rows.filter(
      ({ gateOutAt }) => gateOutAt !== null && isTodayAtBranch(gateOutAt, now, timeZone),
    ),
  };
}

/**
 * The newest gate passes of the branch and its time zone. They are read when the list opens, when
 * the person asks again and when the connection returns.
 */
export function usePassList(connection: Reachability) {
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const passes = useRead(REGISTER_PATH, round, gatePassRegisterSchema);
  // Until it is known, or when it cannot be read, the device's own zone is used.
  const context = useRead(AUTH_CONTEXT_PATH, round, workingContextSchema);
  const timeZone = context.kind === 'ready' ? context.value.timeZone : undefined;
  return { passes, timeZone, readAgain };
}
