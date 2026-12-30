import { useState } from 'react';
import {
  dispatchPassCode,
  gateCheckKeys,
  gatePassCode,
  gateVisitDetailsInputSchema,
  gateVisitResultSchema,
  recordGateInSchema,
  type GateCheck,
  type GatePassRegisterRow,
  type GateVisitResult,
  type RecordGateInInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { wordsNotice } from '../commands/send-failure';
import type { SendTarget } from '../production/use-kept-send';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { isSameText } from './pass-words';
import { useGateCommand } from './use-gate-command';

const GATE_IN_PATH = '/v1/gate/visits';

export type GateCheckKey = (typeof gateCheckKeys)[number];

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
  },
  kept: new Map(),
};

/** Whether the seal on the vehicle is another one than the pass names. */
export function sealDiffers(pass: GatePassRegisterRow, { scannedSeal }: GateInDraft): boolean {
  return scannedSeal !== null && pass.sealRef !== null && !isSameText(scannedSeal, pass.sealRef);
}

/** Whether a check counts as passed: another seal than the pass names fails the seal check, ticked or not. */
export function isCheckPassed(
  key: GateCheckKey,
  pass: GatePassRegisterRow,
  draft: GateInDraft,
): boolean {
  const isWrongSeal = key === 'seal_intact' && sealDiffers(pass, draft);
  return !isWrongSeal && (draft.ticked?.has(key) ?? false);
}

/** One answer per check once one was touched, an unticked one as `passed: false`; none before. */
function checkAnswers(pass: GatePassRegisterRow, draft: GateInDraft): GateCheck[] {
  if (draft.ticked === null) return [];
  return gateCheckKeys.map((key) => ({
    key,
    passed: isCheckPassed(key, pass, draft),
  }));
}

/** The seal a scan names; undefined for the code of a pass, or for text no seal can have. */
function sealFrom(scanned: string): string | undefined {
  const isPass =
    gatePassCode.safeParse(scanned).success || dispatchPassCode.safeParse(scanned).success;
  const seal = gateVisitDetailsInputSchema.shape.sealRef.safeParse(scanned);
  return isPass || !seal.success ? undefined : (seal.data ?? undefined);
}

/** The guard's checks of one inbound pass, and the gate-in that records them once. */
export function useGateIn(pass: GatePassRegisterRow, employeeCode: string, onJudged: () => void) {
  const keptUnder = `${employeeCode} ${pass.gatePassId}`;
  const [draft, setDraft] = useState<GateInDraft>(
    () => gateIn.kept.get(keptUnder)?.work ?? NOTHING_CHECKED,
  );
  const { setNotice, send, ...command } = useGateCommand(gateIn, {
    keptUnder,
    isOpen: pass.state === 'issued',
    onJudged,
  });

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
    if (sealDiffers(pass, next)) scanRefused();
    else scanAccepted();
  };

  const confirm = (readDateNow: ReadDateNow) =>
    send(readDateNow, (businessDate) => ({
      work: draft,
      command: recordGateInSchema.parse({
        commandId: newUuidV7(),
        businessDate,
        vehicleRef: pass.vehicleRef,
        driverName: pass.driverName,
        expectedReceiptIds: [pass.document.id],
        details: { sealRef: draft.scannedSeal, checks: checkAnswers(pass, draft) },
      }),
    }));

  return { ...command, keptUnder, setNotice, draft, toggle, scanSeal, confirm };
}

export type GateIn = ReturnType<typeof useGateIn>;
