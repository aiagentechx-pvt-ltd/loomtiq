import { useCallback, useState } from 'react';
import {
  holdReasonListSchema,
  holdReasonPaths,
  type HandlingUnitView,
  type HoldReasonList,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { allStockOf, lineStatus } from './unit-lines';
import { useRead, type ReadResult } from './use-read';

export type HoldReasonsLoad = ReadResult<HoldReasonList>;

/** The pack's reasons to hold stock, kept while the lookup is open and read again only after a failed read. */
export function useHoldReasons(connection: Reachability) {
  const [round, setRound] = useState(0);
  const reasons = useRead(holdReasonPaths.holdReasons, round, holdReasonListSchema);
  const failed = reasons.kind === 'failed';
  const readAgainIfFailed = useCallback(() => {
    if (failed) setRound((before) => before + 1);
  }, [failed]);
  useWhenConnectionReturns(connection, readAgainIfFailed);
  return { reasons, readAgainIfFailed };
}

/** The reasons a person gave for the holds on this unit, in the words of the list or as their code. */
export function heldForText(unit: HandlingUnitView, reasons: HoldReasonsLoad): string | undefined {
  const heldFor = allStockOf(unit).flatMap((line) =>
    lineStatus(line) === 'on_hold' && line.statusReason !== null ? [line.statusReason] : [],
  );
  if (heldFor.length === 0) return undefined;
  const listed = reasons.kind === 'ready' ? reasons.value.reasons : [];
  const labelOf = (code: string) => listed.find((reason) => reason.code === code)?.label ?? code;
  return [...new Set(heldFor)].map(labelOf).join(', ');
}

/** Why nothing in this unit can be held, or nothing when some of its stock is available. */
export function stockOffReason(unit: HandlingUnitView): MessageKey | undefined {
  const statuses = allStockOf(unit).map(lineStatus);
  if (statuses.length === 0) return 'floor.lookup.hold.off.empty';
  if (statuses.includes('available')) return undefined;
  if (statuses.includes('quality_hold')) return 'floor.lookup.hold.off.quality';
  return statuses.includes('on_hold')
    ? 'floor.lookup.hold.off.held'
    : 'floor.lookup.hold.off.notAvailable';
}

function reasonsOffReason(reasons: HoldReasonsLoad): MessageKey | undefined {
  if (reasons.kind === 'loading') return 'floor.lookup.hold.off.reasonsLoading';
  if (reasons.kind === 'failed') return 'floor.lookup.hold.off.reasonsFailed';
  return reasons.value.reasons.length === 0 ? 'floor.lookup.hold.off.noReasons' : undefined;
}

interface HoldState {
  isForbidden: boolean;
  connection: Reachability;
  reasons: HoldReasonsLoad;
}

/** Why "Put on hold" is off for this unit, or nothing when it is on. */
export function holdOffReason(
  unit: HandlingUnitView,
  { isForbidden, connection, reasons }: HoldState,
): MessageKey | undefined {
  const ofStock = stockOffReason(unit);
  if (ofStock !== undefined) return ofStock;
  if (isForbidden) return 'floor.lookup.hold.forbidden';
  return connection === 'offline' ? 'floor.off.needsNetwork' : reasonsOffReason(reasons);
}
