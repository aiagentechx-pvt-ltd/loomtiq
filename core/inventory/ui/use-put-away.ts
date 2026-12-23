import { useEffect, useRef, useState } from 'react';
import type { PutAwayQueueRow } from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { ChosenPlace } from './put-away-change-cell';
import {
  putAwayAttemptSchema,
  putAwaySends,
  sendPutAway,
  type PutAwayApis,
  type PutAwayAttempt,
  type PutAwaySend,
} from './put-away-commands';

/** A refusal that names one line of one command, with the row that line came from. */
interface RowRefusal {
  rowKey: string;
  message: string;
}

const lineFieldPattern = /^lines\.(\d+)\./;

/** The row a refused command line belongs to, when the refusal names a line of the command. */
function rowRefusalOf(error: unknown, refused: PutAwaySend | undefined): RowRefusal | null {
  if (!(error instanceof InventoryCommandFailure) || refused === undefined) {
    return null;
  }
  const lineIndex = lineFieldPattern.exec(error.field ?? '')?.[1];
  const rowKey = lineIndex === undefined ? undefined : refused.rowKeys[Number(lineIndex)];
  return rowKey === undefined ? null : { rowKey, message: error.message };
}

/** Whether a put-away is running, and what the last one left to say: a refusal, or rows moved. */
function useOutcome() {
  const [failure, setFailure] = useState<string | null>(null);
  const [rowRefusal, setRowRefusal] = useState<RowRefusal | null>(null);
  const [movedCount, setMovedCount] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const firstAttemptSize = useRef<number | null>(null);
  return {
    failure,
    rowRefusal,
    movedCount,
    isBusy,
    /** Starts an attempt at `count` rows; a retry still reports the rows of the first attempt. */
    start: (count: number) => {
      setFailure(null);
      setRowRefusal(null);
      setMovedCount(null);
      setIsBusy(true);
      return (firstAttemptSize.current ??= count);
    },
    fail: (message: string, refusal: RowRefusal | null) => {
      setMovedCount(null);
      setFailure(message);
      setRowRefusal(refusal);
      setIsBusy(false);
    },
    succeed: (size: number) => {
      setMovedCount(size);
      setIsBusy(false);
      firstAttemptSize.current = null;
    },
    clearFailure: () => {
      setFailure(null);
      setRowRefusal(null);
    },
    /** The picked rows changed, so the next attempt is a new put-away. */
    reset: () => {
      setMovedCount(null);
      setRowRefusal(null);
      firstAttemptSize.current = null;
    },
  };
}

/**
 * The rows picked and the place each was given with Change, by row key. A row that leaves the
 * loaded queue (moved, or gone after a reload) is neither picked nor placed any more, so it
 * does not come back picked or placed if a later reload brings it back.
 */
function useRowChoices(rows: readonly PutAwayQueueRow[] | null) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [places, setPlaces] = useState<ReadonlyMap<string, ChosenPlace>>(new Map());
  useEffect(() => {
    if (rows !== null) {
      const loaded = new Set(rows.map((row) => row.rowKey));
      setSelected((before) => keepKeys(before, (rowKey) => loaded.has(rowKey)));
      setPlaces((before) => keepEntries(before, (rowKey) => loaded.has(rowKey)));
    }
  }, [rows]);
  return {
    selected,
    places,
    placeIds: new Map([...places].map(([rowKey, place]) => [rowKey, place.id])),
    toggle: (rowKey: string) => {
      setSelected(toggled(selected, rowKey));
    },
    choosePlace: (rowKey: string, place: ChosenPlace) => {
      setPlaces((before) => new Map(before).set(rowKey, place));
    },
    clearSelection: () => {
      setSelected(new Set());
    },
    /** Keeps the places of the rows for which `keep` holds; the others moved. */
    keepPlaces: (keep: (rowKey: string) => boolean) => {
      setPlaces((before) => keepEntries(before, keep));
    },
  };
}

function keepKeys(keys: ReadonlySet<string>, keep: (key: string) => boolean): ReadonlySet<string> {
  return [...keys].every(keep) ? keys : new Set([...keys].filter(keep));
}

function keepEntries<Value>(
  entries: ReadonlyMap<string, Value>,
  keep: (key: string) => boolean,
): ReadonlyMap<string, Value> {
  return [...entries.keys()].every(keep)
    ? entries
    : new Map([...entries].filter(([key]) => keep(key)));
}

function toggled(keys: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(keys);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}

/** An earlier send that was saved is done, so the attempt goes on to its other command. */
async function sendUnlessSaved(apis: PutAwayApis, next: PutAwaySend): Promise<void> {
  try {
    await sendPutAway(apis, next);
  } catch (error) {
    if (!(error instanceof CommandNotJudgedError && error.outcome === 'alreadySaved')) {
      throw error;
    }
  }
}

/** Runs one attempt at a time and keeps it, with its command ids, while its result is not known. */
function useAttempt(apis: PutAwayApis) {
  const { timeZone } = useBranchClock();
  const unitIds = useIntentCommandId();
  const lineIds = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'inventory.putAway',
    schema: putAwayAttemptSchema,
  });

  function newAttempt(
    picked: readonly PutAwayQueueRow[],
    placeIds: ReadonlyMap<string, string>,
  ): PutAwayAttempt | null {
    const sends = putAwaySends({
      picked,
      placeIds,
      businessDate: branchPlainDate(new Date(), timeZone),
      unitIds,
      lineIds,
    });
    return sends === null ? null : { rowCount: picked.length, sends };
  }

  /** Runs the sends in order; `onSent` hears each one that went through before a failure. */
  async function run(attempt: PutAwayAttempt, onSent: () => void) {
    await send(attempt, async ({ sends }) => {
      for (const next of sends) {
        await sendUnlessSaved(apis, next);
        onSent();
      }
    });
    unitIds.finish();
    lineIds.finish();
  }

  function failureWords(error: unknown): string {
    return error instanceof InventoryCommandFailure ? error.message : notJudgedWords(error);
  }

  return { held, offer, dropOffer, newAttempt, run, failureWords };
}

/**
 * Moves the picked pallets and loose lines, whole, each to the place chosen for its row. Pallets
 * and lines are two commands, each with its own id; a retry sends both again and the server
 * replays the one that already went through. While the result is not known, the same sends go again
 * and the picks and places are locked. `rows` are the loaded rows, or null until they are:
 * a pick or place whose row has left the queue is forgotten. `confirm` sends each row to the place
 * chosen with Change; given the places suggested for the rows, it sends a row with no choice there.
 */
export function usePutAway(
  apis: PutAwayApis,
  reload: () => void,
  rows: readonly PutAwayQueueRow[] | null,
) {
  const t = useMessages();
  const { selected, places, placeIds, toggle, choosePlace, clearSelection, keepPlaces } =
    useRowChoices(rows);
  const outcome = useOutcome();
  const { held, offer, dropOffer, newAttempt, run, failureWords } = useAttempt(apis);

  async function confirm(suggestedPlaceIds: ReadonlyMap<string, string> = new Map()) {
    const picked = (rows ?? []).filter((row) => selected.has(row.rowKey));
    const attempt = held ?? newAttempt(picked, new Map([...suggestedPlaceIds, ...placeIds]));
    if (attempt === null) {
      outcome.fail(t('inventory.putAway.error.invalid'), null);
      return;
    }
    const attemptSize = outcome.start(attempt.rowCount);
    let sentCount = 0;
    try {
      await run(attempt, () => {
        sentCount += 1;
      });
      clearSelection();
      keepPlaces((rowKey) => !selected.has(rowKey));
      outcome.succeed(attemptSize);
    } catch (error) {
      outcome.fail(failureWords(error), rowRefusalOf(error, attempt.sends[sentCount]));
    }
    if (sentCount > 0) {
      reload();
    }
  }

  return {
    selected,
    toggle: (rowKey: string) => {
      outcome.reset();
      toggle(rowKey);
    },
    clear: () => {
      clearSelection();
      keepPlaces(() => false);
      outcome.reset();
    },
    places,
    choosePlace,
    failure: outcome.failure,
    /** The refusal of one line, with its row, or null. The row keeps its place. */
    rowRefusal: outcome.rowRefusal,
    movedCount: outcome.movedCount,
    isBusy: outcome.isBusy,
    /** The picks and places cannot change while a send runs or its result is not known. */
    isLocked: outcome.isBusy || held !== null,
    /** The rows of the attempt whose result is not known, or null. */
    heldRowCount: held?.rowCount ?? null,
    confirm,
    offer,
    drop: () => {
      dropOffer();
      outcome.clearFailure();
    },
  };
}
