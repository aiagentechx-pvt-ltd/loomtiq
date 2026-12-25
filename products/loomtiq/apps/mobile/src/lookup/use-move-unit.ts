import { useEffect, useRef, useState } from 'react';
import {
  handlingUnitPaths,
  inventoryCommandErrors,
  inventoryReadPaths,
  moveHandlingUnitsCommandSchema,
  moveHandlingUnitsResultSchema,
  placeRuleErrors,
  scanResultSchema,
  type HandlingUnitView,
  type MoveHandlingUnitsCommand,
  type ScanResult,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type Reachability } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendFailure,
} from '../commands/send-failure';
import { scanFailureNotice } from '../putaway/putaway-notices';
import type { BusinessDateLoad } from '../putaway/putaway-queue';
import { onlyPlaceIn, placeCode, type ScannedPlace } from '../putaway/putaway-steps';

/**
 * The moves sent whose outcome is not known, by unit. The lookup keeps them while it is open: the
 * same body, with the same `commandId`, is the only move that may be sent for that unit until the
 * server answers (rule 11), and its bin cannot change.
 */
export type UnansweredMoves = Map<string, { command: MoveHandlingUnitsCommand; bin: ScannedPlace }>;

/** A move the server saved; `wasAlreadySaved` when it said only that an earlier send was. */
export interface SavedMove {
  wasAlreadySaved: boolean;
}

interface MoveUnitInput {
  unit: HandlingUnitView;
  connection: Reachability;
  businessDate: BusinessDateLoad;
  unanswered: UnansweredMoves;
  back: () => void;
  onMoved: (move: SavedMove) => void;
  onForbidden: () => void;
}

const MOVE_WORDS = {
  forbidden: 'floor.lookup.move.forbidden',
  signedOut: 'floor.putaway.signedOut',
  unknown: 'floor.lookup.move.unknown',
} as const;

/** The refusals a worker can act on by scanning another bin, in the worker's language. */
const BIN_REFUSALS: ReadonlyMap<string | undefined, MessageKey> = new Map([
  [placeRuleErrors.zoneMismatch.code, 'floor.lookup.move.zoneRefused'],
  [inventoryCommandErrors.routeNotAllowed.code, 'floor.lookup.move.routeRefused'],
]);

const isForbidden = (error: unknown) =>
  error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden;

function moveFailure(error: unknown, bin: ScannedPlace): SendFailure {
  const failure = sendFailureWith(error, MOVE_WORDS);
  const binRefusal = error instanceof FieldApiError ? BIN_REFUSALS.get(error.code) : undefined;
  return binRefusal === undefined
    ? failure
    : { ...failure, notice: wordsNotice(binRefusal, { place: placeCode(bin) }) };
}

type BinVerdict = { kind: 'accepted'; bin: ScannedPlace } | { kind: 'refused'; notice: Notice };

/** The bin a scan names: exactly one place, and another one than where the unit is. */
function binFrom({ scanned, references }: ScanResult, unit: HandlingUnitView): BinVerdict {
  const refused = (notice: Notice): BinVerdict => ({ kind: 'refused', notice });
  if (references.length === 0) {
    return refused(wordsNotice('floor.home.noMatch', { code: scanned }));
  }
  const bin = onlyPlaceIn(references);
  if (bin === undefined) return refused(wordsNotice('floor.putaway.notOneBin'));
  return bin.locationId === unit.location?.id
    ? refused(wordsNotice('floor.lookup.move.samePlace', { place: placeCode(bin) }))
    : { kind: 'accepted', bin };
}

function newMove(
  unitId: string,
  bin: ScannedPlace,
  businessDate: string,
): MoveHandlingUnitsCommand {
  return moveHandlingUnitsCommandSchema.parse({
    commandId: newUuidV7(),
    businessDate,
    lines: [{ handlingUnitId: unitId, toLocationId: bin.locationId }],
  });
}

interface BinScanInput {
  unit: HandlingUnitView;
  /** The move of this unit with no answer yet: its bin and its notice are shown again. */
  earlierBin: ScannedPlace | undefined;
  /** Why no bin may be scanned now. */
  scanOffNotice: () => Notice | undefined;
}

/** The scan of the bin a unit goes to, with the notice of the step. */
function useBinScan({ unit, earlierBin, scanOffNotice }: BinScanInput) {
  const api = useFieldApi();
  /** Counts scans and leaving the step: only the newest scan's answer counts. */
  const turn = useRef(0);
  const [bin, setBin] = useState(earlierBin);
  const [lastCode, setLastCode] = useState<string>();
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    earlierBin === undefined ? undefined : wordsNotice(MOVE_WORDS.unknown),
  );
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const refuse = (reason: Notice) => {
    scanRefused();
    setNotice(reason);
  };

  const handleScan = async (code: string) => {
    const offNotice = scanOffNotice();
    if (offNotice !== undefined) {
      refuse(offNotice);
      return;
    }
    turn.current += 1;
    const mine = turn.current;
    setLastCode(code);
    setNotice(undefined);
    // The bin scanned before must not be sent while the new scan is read, or after it is refused.
    setBin(undefined);
    const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
    const verdict = await api.read(path, scanResultSchema).then(
      (result) => binFrom(result, unit),
      (error: unknown): BinVerdict => ({ kind: 'refused', notice: scanFailureNotice(error) }),
    );
    if (mine !== turn.current) return;
    if (verdict.kind === 'refused') {
      refuse(verdict.notice);
      return;
    }
    scanAccepted();
    setBin(verdict.bin);
  };

  return { bin, notice, setNotice, lastCode, handleScan };
}

/** The move of one unit: the scan of its bin, and the confirm that posts it once. */
export function useMoveUnit(input: MoveUnitInput) {
  const { unit, connection, businessDate, unanswered, back, onMoved, onForbidden } = input;
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const [sending, setSending] = useState(false);

  const scanOffNotice = (): Notice | undefined => {
    if (sendingNow.current) return wordsNotice('floor.lookup.move.off.sending');
    if (unanswered.has(unit.id)) return wordsNotice('floor.putaway.locked');
    return connection === 'offline' ? wordsNotice('floor.off.needsNetwork') : undefined;
  };
  const scan = useBinScan({
    unit,
    earlierBin: unanswered.get(unit.id)?.bin,
    scanOffNotice,
  });
  const { bin, setNotice } = scan;

  /** What is sent now: the move with no answer yet as it was, or a new one for the scanned bin. */
  const moveToSend = () => {
    const earlier = unanswered.get(unit.id);
    if (earlier !== undefined || bin === undefined || businessDate.kind !== 'date') return earlier;
    return { command: newMove(unit.id, bin, businessDate.date), bin };
  };

  const confirm = async () => {
    const move = moveToSend();
    if (sendingNow.current || move === undefined) return;
    const sentBefore = unanswered.has(unit.id);
    sendingNow.current = true;
    setSending(true);
    setNotice(undefined);
    // Kept before it is sent, so a worker who leaves and comes back cannot make a second move of it.
    unanswered.set(unit.id, move);
    try {
      await api.send(handlingUnitPaths.transfer, move.command, moveHandlingUnitsResultSchema);
      unanswered.delete(unit.id);
      onMoved({ wasAlreadySaved: false });
    } catch (error) {
      const failure = moveFailure(error, move.bin);
      // A send that was turned away unjudged says nothing about an earlier send of the same move.
      const settled = failure.outcome === 'notJudged' ? !sentBefore : failure.outcome !== 'unknown';
      if (settled) unanswered.delete(unit.id);
      setNotice(failure.notice);
      if (failure.outcome === 'alreadySaved') onMoved({ wasAlreadySaved: true });
      // The step stays open while an earlier send has no answer: the worker can still send it again.
      if (settled && isForbidden(error)) onForbidden();
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  };

  /** The answer to a move being sent must reach the worker, so the step stays open until it came. */
  const leave = () => {
    if (sendingNow.current) setNotice(wordsNotice('floor.lookup.move.off.sending'));
    else back();
  };

  return { ...scan, confirm, sending, leave };
}
