import {
  gateStopReadPaths,
  gateStopSchema,
  gateStopsSchema,
  inventoryReadLimits,
  type GateStop,
  type GateStopReason,
} from '@loomtiq/contracts';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useKeptRead, useRead, type ReadResult } from '../lookup/use-read';
import { useStopRights } from './use-stop-rights';

const HELD_PATH = `${gateStopReadPaths.stops}?status=held&pageSize=${inventoryReadLimits.pageSizeMax}`;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

type Translate = (key: MessageKey, values?: MessageValues) => string;

/** The vehicles held in the branch, the newest first; undefined for a person who may not see them. */
export function useHeldStops(round: number) {
  const rights = useStopRights(round);
  const canView = rights.kind === 'ready' && rights.value.canView;
  const stops = useRead(canView ? HELD_PATH : undefined, round, gateStopsSchema);
  // Rights that could not be read do not hide the tab: it says that the read failed.
  if (rights.kind === 'failed') return rights;
  return canView ? stops : undefined;
}

/** One held vehicle as the server has it now. */
export function useHeldStop(gateStopId: string, round: number): ReadResult<GateStop> {
  const path = gateStopReadPaths.stop.replace('{gateStopId}', gateStopId);
  return useKeptRead(useRead(path, round, gateStopSchema));
}

/** The time a vehicle is held, as of the server's clock. */
export function heldTime(heldSeconds: number, t: Translate) {
  const allMinutes = Math.floor(heldSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(allMinutes / MINUTES_PER_HOUR);
  const minutes = allMinutes % MINUTES_PER_HOUR;
  return hours === 0
    ? t('floor.gate.held.minutes', { minutes })
    : t('floor.gate.held.hours', { hours, minutes });
}

/** The numbers of a stop's expected receipts; one the person may not see says so. */
export const receiptNumbers = (stop: GateStop, t: Translate): string[] =>
  stop.expectedReceipts.map(({ number }) => number ?? t('floor.gate.held.receiptHidden'));

/** The pack's words for a reason, or its code while they could not be read. */
export const reasonWords = (code: string, reasons: readonly GateStopReason[]): string =>
  reasons.find((reason) => reason.code === code)?.label ?? code;
