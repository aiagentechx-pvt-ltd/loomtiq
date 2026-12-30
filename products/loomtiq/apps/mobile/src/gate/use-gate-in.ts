import { useState } from 'react';
import {
  dispatchPassCode,
  gateCheckKeys,
  gatePassCode,
  gateCommandErrors,
  gateStopErrors,
  gateVisitDetailsInputSchema,
  gateVisitResultSchema,
  recordGateInSchema,
  type GateCheck,
  type GateVisitResult,
  type RecordGateInInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { wordsNotice } from '../commands/send-failure';
import type { SendTarget } from '../production/use-kept-send';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { isSameText } from './pass-words';
import { useGateCommand, type GateCommandOptions } from './use-gate-command';

const GATE_IN_PATH = '/v1/gate/visits';

export type GateCheckKey = (typeof gateCheckKeys)[number];

/** The vehicle that a gate-in lets onto the site, from its pass or from the stop it was held in. */
export interface GateArrival {
  vehicleRef: string;
  driverName: string;
  /** The seal on the pass; null when it names none, or when only the stop is known. */
  sealRef: string | null;
  expectedReceiptIds: string[];
  /** The stop that the gate-in ends. */
  gateStopId?: string;
}

/** What the guard has answered so far. */
interface GateInDraft {
  /** The checks ticked; null until the guard touches one, so that no answer is sent for them. */
  ticked: ReadonlySet<GateCheckKey> | null;
  /** The seal read from the vehicle, not the one on the pass. */
  scannedSeal: string | null;
}

const NOTHING_CHECKED: GateInDraft = { ticked: null, scannedSeal: null };

const gateIn: SendTarget<RecordGateInInput, GateInDraft, GateVisitResult> = {
  path: GATE_IN_PATH,
  resultSchema: gateVisitResultSchema,
  words: {
    forbidden: 'floor.gate.check.forbidden',
    signedOut: 'floor.receive.action.signedOut',
    unknown: 'floor.receive.action.unknown',
    refusals: {
      [gateStopErrors.gateStopNotHeld.code]: 'floor.gate.held.decided',
      [gateCommandErrors.expectedReceiptNotFound.code]: 'floor.gate.check.otherBranch',
      [gateStopErrors.gateStopNotFound.code]: 'floor.gate.held.otherBranch',
      [gateStopErrors.gateStopEditRequired.code]: 'floor.gate.held.mayNotLetIn',
    },
  },
  kept: new Map(),
};

/** Whether the seal on the vehicle is another one than the pass names. */
export function sealDiffers(arrival: GateArrival, { scannedSeal }: GateInDraft): boolean {
  return (
    scannedSeal !== null && arrival.sealRef !== null && !isSameText(scannedSeal, arrival.sealRef)
  );
}

/** Whether a check counts as passed: another seal than the pass names fails the seal check, ticked or not. */
export function isCheckPassed(
  key: GateCheckKey,
  arrival: GateArrival,
  draft: GateInDraft,
): boolean {
  const isWrongSeal = key === 'seal_intact' && sealDiffers(arrival, draft);
  return !isWrongSeal && (draft.ticked?.has(key) ?? false);
}

/** One answer per check once one was touched, an unticked one as `passed: false`; none before. */
function checkAnswers(arrival: GateArrival, draft: GateInDraft): GateCheck[] {
  if (draft.ticked === null) return [];
  return gateCheckKeys.map((key) => ({
    key,
    passed: isCheckPassed(key, arrival, draft),
  }));
}

/** The seal a scan names; undefined for the code of a pass, or for text no seal can have. */
function sealFrom(scanned: string): string | undefined {
  const isPass =
    gatePassCode.safeParse(scanned).success || dispatchPassCode.safeParse(scanned).success;
  const seal = gateVisitDetailsInputSchema.shape.sealRef.safeParse(scanned);
  return isPass || !seal.success ? undefined : (seal.data ?? undefined);
}

/** The guard's checks of one vehicle, and the gate-in that records them once. */
export function useGateIn(arrival: GateArrival, options: GateCommandOptions) {
  const [draft, setDraft] = useState<GateInDraft>(
    () => gateIn.kept.get(options.keptUnder)?.work ?? NOTHING_CHECKED,
  );
  const { setNotice, send, ...command } = useGateCommand(gateIn, options);

  const toggle = (key: GateCheckKey) => {
    const ticked = new Set(draft.ticked);
    if (!ticked.delete(key)) ticked.add(key);
    setDraft({ ...draft, ticked });
  };

  const scanSeal = (scanned: string) => {
    if (command.isLocked || command.isSaved) {
      scanRefused();
      return;
    }
    const scannedSeal = sealFrom(scanned);
    if (scannedSeal === undefined) {
      scanRefused();
      setNotice(wordsNotice('floor.gate.check.notASeal'));
      return;
    }
    setNotice(undefined);
    const next = { ...draft, scannedSeal };
    setDraft(next);
    if (sealDiffers(arrival, next)) scanRefused();
    else scanAccepted();
  };

  const confirm = (readDateNow: ReadDateNow) =>
    send(readDateNow, (businessDate) => ({
      work: draft,
      command: recordGateInSchema.parse({
        commandId: newUuidV7(),
        businessDate,
        vehicleRef: arrival.vehicleRef,
        driverName: arrival.driverName,
        expectedReceiptIds: arrival.expectedReceiptIds,
        gateStopId: arrival.gateStopId,
        details: { sealRef: draft.scannedSeal, checks: checkAnswers(arrival, draft) },
      }),
    }));

  return { ...command, setNotice, draft, toggle, scanSeal, confirm };
}

export type GateIn = ReturnType<typeof useGateIn>;
