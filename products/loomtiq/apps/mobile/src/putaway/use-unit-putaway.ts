import { useEffect, useRef, useState } from 'react';
import {
  handlingUnitPaths,
  inventoryReadPaths,
  moveHandlingUnitsCommandSchema,
  moveHandlingUnitsResultSchema,
  scanResultSchema,
  type MoveHandlingUnitsCommand,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import type { LastPutAway } from './putaway-frame';
import {
  scanFailureNotice,
  scanRefusalNotice,
  sendFailure,
  wordsNotice,
  type Notice,
} from './putaway-notices';
import type { BusinessDateLoad } from './putaway-queue';
import {
  NOTHING_SCANNED,
  applyScan,
  differsFromSuggestion,
  type HandlingUnitRow,
  type PutawayProgress,
} from './putaway-steps';
import { useSuggestion } from './use-suggestion';

/**
 * A put-away sent whose outcome is not known, by unit. It is kept by the screen, so it outlives the
 * unit's own screen: the same body, with the same `commandId`, is the only thing that may be sent
 * for that unit until the server answers (rule 11), and its bin cannot change.
 */
interface UnansweredSend {
  command: MoveHandlingUnitsCommand;
  progress: PutawayProgress;
}
export type UnansweredSends = Map<string, UnansweredSend>;

/** Forgets the sends of units that left the queue: they were applied, or the unit went another way. */
export function forgetGoneUnits(unanswered: UnansweredSends, units: readonly HandlingUnitRow[]) {
  const present = new Set(units.map((unit) => unit.handlingUnit.id));
  for (const unitId of unanswered.keys()) {
    if (!present.has(unitId)) unanswered.delete(unitId);
  }
}

interface UnitPutawayInput {
  unit: HandlingUnitRow;
  connection: Reachability;
  businessDate: BusinessDateLoad;
  unanswered: UnansweredSends;
  onPutAway: (unit: LastPutAway) => void;
}

/** What decides whether a scan may start and whether its answer still counts. */
interface ScanGuards {
  /** A put-away is being sent: nothing else may be. */
  sending: { current: boolean };
  /** Counts scans, sends and leaving the screen: only the newest scan's answer counts. */
  turn: { current: number };
  /** The place the server suggests, once read: a scan of another bin warns. */
  suggestedPlaceId: string | undefined;
}

/** The scans of one put-away: the unit, then the bin. Only the newest scan's answer counts. */
function useScanSteps(
  { unit, connection, unanswered }: UnitPutawayInput,
  { sending, turn, suggestedPlaceId }: ScanGuards,
  setNotice: (notice: Notice | undefined) => void,
) {
  const api = useFieldApi();
  const unitId = unit.handlingUnit.id;
  const [progress, setProgress] = useState<PutawayProgress>(
    () => unanswered.get(unitId)?.progress ?? NOTHING_SCANNED,
  );
  const [lastCode, setLastCode] = useState<string>();

  const refuse = (notice: Notice) => {
    scanRefused();
    setNotice(notice);
  };

  const handleScan = async (code: string) => {
    if (sending.current) {
      refuse(wordsNotice('floor.putaway.off.sending'));
      return;
    }
    if (unanswered.has(unitId)) {
      refuse(wordsNotice('floor.putaway.locked'));
      return;
    }
    turn.current += 1;
    const mine = turn.current;
    setLastCode(code);
    setNotice(undefined);
    if (connection === 'offline') {
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    try {
      const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
      const { references } = await api.read(path, scanResultSchema);
      if (mine !== turn.current) return;
      const verdict = applyScan(progress, unitId, references);
      if (verdict.kind === 'accepted') {
        scanAccepted();
        setProgress(verdict.progress);
        // The server decides whether the other bin may take the stock: this only tells the worker.
        if (differsFromSuggestion(verdict.progress.bin, suggestedPlaceId)) scanRefused();
      } else if (references.length === 0) {
        refuse(wordsNotice('floor.home.noMatch', { code }));
      } else {
        refuse(scanRefusalNotice(verdict.reason, unit.handlingUnit.code));
      }
    } catch (error) {
      if (mine === turn.current) refuse(scanFailureNotice(error));
    }
  };

  return { progress, lastCode, handleScan };
}

/** The command for this unit and bin, or nothing without a business date; a new `commandId` is made once per intent. */
function newCommand(
  unitId: string,
  toLocationId: string,
  businessDate: BusinessDateLoad,
): MoveHandlingUnitsCommand | undefined {
  if (businessDate.kind !== 'date') return undefined;
  return moveHandlingUnitsCommandSchema.parse({
    commandId: newUuidV7(),
    businessDate: businessDate.date,
    lines: [{ handlingUnitId: unitId, toLocationId }],
  });
}

/** The one put-away for a unit: its scans, its notice, and the confirm that posts it. */
export function useUnitPutaway(input: UnitPutawayInput) {
  const { unit, businessDate, unanswered, onPutAway } = input;
  const unitId = unit.handlingUnit.id;
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const turn = useRef(0);
  const here = useRef(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unanswered.has(unitId) ? wordsNotice('floor.putaway.sendFailed') : undefined,
  );
  const suggestion = useSuggestion(unitId, input.connection);
  const suggestedPlaceId = suggestion.load.kind === 'place' ? suggestion.load.place.id : undefined;
  const { progress, lastCode, handleScan } = useScanSteps(
    input,
    { sending: sendingNow, turn, suggestedPlaceId },
    setNotice,
  );
  useEffect(
    () => () => {
      here.current = false;
      turn.current += 1;
    },
    [],
  );

  const confirm = async () => {
    const toLocationId = progress.bin?.locationId;
    if (sendingNow.current || toLocationId === undefined) return;
    const command =
      unanswered.get(unitId)?.command ?? newCommand(unitId, toLocationId, businessDate);
    if (command === undefined) return;
    sendingNow.current = true;
    // An answer to a scan still on its way must not change the bin that is being sent.
    turn.current += 1;
    setSending(true);
    setNotice(undefined);
    try {
      await api.send(handlingUnitPaths.putAway, command, moveHandlingUnitsResultSchema);
      unanswered.delete(unitId);
      onPutAway({ code: unit.handlingUnit.code, wasAlreadySaved: false });
    } catch (error) {
      const failure = sendFailure(error);
      if (failure.outcome === 'refused') unanswered.delete(unitId);
      if (failure.outcome === 'alreadySaved') {
        unanswered.delete(unitId);
        onPutAway({ code: unit.handlingUnit.code, wasAlreadySaved: true });
        return;
      }
      if (failure.outcome === 'unknown') unanswered.set(unitId, { command, progress });
      if (here.current) setNotice(failure.notice);
    } finally {
      sendingNow.current = false;
      if (here.current) setSending(false);
    }
  };

  return { progress, notice, setNotice, lastCode, handleScan, confirm, sending, suggestion };
}
