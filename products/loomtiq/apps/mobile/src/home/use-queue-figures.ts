import { useCallback, useState } from 'react';
import {
  gateReadPaths,
  inboundSummarySchema,
  inventoryReadPaths,
  onSiteVisitsSchema,
  purchasingReadPaths,
  putAwayQueuePageSchema,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type Reachability } from '@loomtiq/mobile-kit';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useRead, type ReadResult } from '../lookup/use-read';

/** Shown for a figure that is being read, or that could not be. */
export const NO_FIGURE = '—';

// Each answer carries its count for every page, so one row is enough.
const ON_SITE_PATH = `${gateReadPaths.onSite}?pageSize=1`;
const PUT_AWAY_PATH = `${inventoryReadPaths.putAwayQueue}?bucket=released&pageSize=1`;

interface QueueFigure {
  labelKey: MessageKey;
  text: string;
}

const isForbidden = (read: ReadResult<unknown>): boolean =>
  read.kind === 'failed' &&
  read.error instanceof FieldApiError &&
  read.error.kind === FieldApiErrorKind.forbidden;

/** One figure of the queue; undefined where the person may not see what it counts. */
function figureOf<T>(
  labelKey: MessageKey,
  read: ReadResult<T>,
  countOf: (value: T) => number,
): QueueFigure | undefined {
  if (read.kind === 'ready') return { labelKey, text: String(countOf(read.value)) };
  return isForbidden(read) ? undefined : { labelKey, text: NO_FIGURE };
}

/**
 * What waits at the branch: vehicles on site, deliveries expected today and units to put away, and
 * whether the person may see the gate.
 * They are read when the home opens and when the connection returns, each on its own, so one that
 * fails leaves the others.
 */
export function useQueueFigures(connection: Reachability): {
  figures: QueueFigure[];
  seesGate: boolean;
} {
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const onSite = useRead(ON_SITE_PATH, round, onSiteVisitsSchema);
  const inbound = useRead(purchasingReadPaths.inboundSummary, round, inboundSummarySchema);
  const putAway = useRead(PUT_AWAY_PATH, round, putAwayQueuePageSchema);
  const figures = [
    figureOf('floor.home.queue.vehicles', onSite, ({ total }) => total),
    figureOf('floor.home.queue.expectedToday', inbound, ({ expectedToday }) => expectedToday),
    figureOf('floor.home.queue.putAway', putAway, ({ counts }) => counts.released),
  ].filter((figure) => figure !== undefined);
  // The vehicles on site and the gate passes ask for the same right.
  return { figures, seesGate: onSite.kind !== 'loading' && !isForbidden(onSite) };
}
