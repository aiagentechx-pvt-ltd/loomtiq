import {
  gateStopReadPaths,
  gateStopSchema,
  gateStopsSchema,
  inventoryReadLimits,
  type GateStop,
  type GateStopReason,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import { useKeptRead, useRead, type ReadResult } from '../lookup/use-read';
import { useStopRights } from './use-stop-rights';

const HELD_PATH = `${gateStopReadPaths.stops}?status=held&pageSize=${inventoryReadLimits.pageSizeMax}`;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** The vehicles held in the branch, the newest first; undefined for a person who may not see them. */
export function useHeldStops(round: number) {
  const rights = useStopRights(round);
  const canView = rights.kind === 'ready' && rights.value.canView;
  const stops = useRead(canView ? HELD_PATH : undefined, round, gateStopsSchema);
  return canView ? stops : undefined;
}

/** One held vehicle as the server has it now. */
export function useHeldStop(gateStopId: string, round: number): ReadResult<GateStop> {
  const path = gateStopReadPaths.stop.replace('{gateStopId}', gateStopId);
  return useKeptRead(useRead(path, round, gateStopSchema));
}

/** The time a vehicle is held, as of the server's clock. */
export function heldTime(
  heldSeconds: number,
  t: (...line: Parameters<typeof translate>) => string,
) {
  const allMinutes = Math.floor(heldSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(allMinutes / MINUTES_PER_HOUR);
  const minutes = allMinutes % MINUTES_PER_HOUR;
  return hours === 0
    ? t('floor.gate.held.minutes', { minutes })
    : t('floor.gate.held.hours', { hours, minutes });
}

/** The pack's words for a reason, or its code while they could not be read. */
export const reasonWords = (code: string, reasons: readonly GateStopReason[]): string =>
  reasons.find((reason) => reason.code === code)?.label ?? code;
