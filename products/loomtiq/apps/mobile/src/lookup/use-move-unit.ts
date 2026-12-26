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
import { FieldApiError, type Reachability } from '@loomtiq/mobile-kit';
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
import { useUnitSend } from './use-unit-send';
import type { UnitStep } from './use-unit-step';

/** A move that was sent, with the bin it goes to. */
export interface SentMove {
  command: MoveHandlingUnitsCommand;
  bin: ScannedPlace;
}

interface MoveUnitInput extends UnitStep<SentMove> {
  connection: Reachability;
  businessDate: BusinessDateLoad;
}

const MOVE_WORDS = {
  forbidden: 'floor.lookup.move.forbidden',
  signedOut: 'floor.putaway.signedOut',
  unknown: 'floor.lookup.move.unknown',
} as const;

/** The refusals a worker can act on by scanning another bin, in the worker's language. */
const BIN_REFUSALS: ReadonlyMap<string, MessageKey> = new Map([
  [placeRuleErrors.zoneMismatch.code, 'floor.lookup.move.zoneRefused'],
  [inventoryCommandErrors.routeNotAllowed.code, 'floor.lookup.move.routeRefused'],
]);

function moveFailure(error: unknown, { bin }: SentMove): SendFailure {
  const failure = sendFailureWith(error, MOVE_WORDS);
  const code = error instanceof FieldApiError ? error.code : undefined;
  const binRefusal = code === undefined ? undefined : BIN_REFUSALS.get(code);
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
  /** The bin of this unit's move with no answer yet: it is shown again. */
  earlierBin: ScannedPlace | undefined;
  connection: Reachability;
  /** Why the bin may not change now. */
  binLockedNotice: () => Notice | undefined;
  showNotice: (notice: Notice | undefined) => void;
}

/** The scan of the bin a unit goes to. */
function useBinScan(input: BinScanInput) {
  const { unit, earlierBin, connection, binLockedNotice, showNotice } = input;
  const api = useFieldApi();
  /** Counts scans and leaving the step: only the newest scan's answer counts. */
  const turn = useRef(0);
  const [bin, setBin] = useState(earlierBin);
  const [lastCode, setLastCode] = useState<string>();
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const refuse = (reason: Notice) => {
    scanRefused();
    showNotice(reason);
  };

  const handleScan = async (code: string) => {
    const lockedNotice = binLockedNotice();
    if (lockedNotice !== undefined) {
      refuse(lockedNotice);
      return;
    }
    turn.current += 1;
    const mine = turn.current;
    setLastCode(code);
    showNotice(undefined);
    // The bin scanned before must not be sent while the new scan is read, or after it is refused.
    setBin(undefined);
    if (connection === 'offline') {
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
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

  return { bin, lastCode, handleScan };
}

/** The move of one unit: the scan of its bin, and the confirm that posts it once. */
export function useMoveUnit(input: MoveUnitInput) {
  const { unit, connection, businessDate, unanswered } = input;
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unanswered.has(unit.id) ? wordsNotice(MOVE_WORDS.unknown) : undefined,
  );
  const { send, sending, isSending, leave } = useUnitSend<SentMove>({
    ...input,
    path: handlingUnitPaths.transfer,
    resultSchema: moveHandlingUnitsResultSchema,
    failureOf: moveFailure,
    sendingKey: 'floor.lookup.move.off.sending',
    showNotice: setNotice,
  });
  const binLockedNotice = (): Notice | undefined => {
    if (isSending()) return wordsNotice('floor.lookup.move.off.sending');
    return unanswered.has(unit.id) ? wordsNotice('floor.putaway.locked') : undefined;
  };
  const { bin, lastCode, handleScan } = useBinScan({
    unit,
    earlierBin: unanswered.get(unit.id)?.bin,
    connection,
    binLockedNotice,
    showNotice: setNotice,
  });

  const confirm = () =>
    send(() =>
      bin === undefined || businessDate.kind !== 'date'
        ? undefined
        : { command: newMove(unit.id, bin, businessDate.date), bin },
    );

  return { bin, notice, setNotice, lastCode, handleScan, confirm, sending, leave };
}
