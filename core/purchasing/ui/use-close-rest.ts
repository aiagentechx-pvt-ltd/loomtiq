import { useState } from 'react';
import {
  closeRestErrors,
  inventoryCommandLimits,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
  type CloseExpectedReceiptRestResult,
  type CloseRestDecision,
  type ExpectedReceiptDetail,
} from '@loomtiq/contracts';
import { useHeldCommand } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { closeRestBody, startRestClosing, type RestChoice } from './close-rest-logic';
import { refusalText } from './purchasing-error-messages';
import type { PurchasingRestApi } from './purchasing-read-api';

/** What is filled in so far for one line of the rest. */
export interface RestLineEntry {
  decision?: CloseRestDecision;
  reasonCode?: string;
  note: string;
}

const EMPTY_ENTRY: RestLineEntry = { note: '' };

/** Why the rest was not closed. Reloading helps when what is still expected is no longer what is shown. */
interface ClosingProblem {
  words: string;
  canReload: boolean;
}

/** Refusals that say more here than in the catalogue, which every purchasing command shares. */
const closingWords = new Map<string, MessageKey>([
  [purchasingCommandErrors.approvalRequired.code, 'purchasing.closeRest.needsSecondPerson'],
  [purchasingCommandErrors.samePersonApproval.code, 'purchasing.closeRest.samePerson'],
]);

const changedCodes: readonly string[] = [
  closeRestErrors.restDoesNotMatch.code,
  purchasingCommandErrors.nothingStillExpected.code,
  WriteErrorCode.conflict,
];

function problemOf(failure: WriteFailureBody, t: ReturnType<typeof useMessages>): ClosingProblem {
  if (changedCodes.includes(failure.code)) {
    return { words: t('purchasing.closeRest.changed'), canReload: true };
  }
  const key = closingWords.get(failure.code);
  return { words: key ? t(key) : refusalText(failure, t), canReload: false };
}

export function isNoteTooLong(note: string): boolean {
  return note.trim().length > inventoryCommandLimits.noteLength;
}

function choiceOf({ decision, reasonCode, note }: RestLineEntry): RestChoice | null {
  if (decision === undefined || reasonCode === undefined || isNoteTooLong(note)) {
    return null;
  }
  return { decision, reasonCode, note: note.trim() === '' ? null : note.trim() };
}

function completeChoices(
  entries: ReadonlyMap<string, RestLineEntry>,
): ReadonlyMap<string, RestChoice> {
  return new Map(
    [...entries].flatMap(([lineId, entry]) => {
      const choice = choiceOf(entry);
      return choice === null ? [] : [[lineId, choice] as const];
    }),
  );
}

/**
 * Closes the rest of one expected receipt as it was read. The closing keeps its command id, and
 * while a send has no known answer the same command is sent again unchanged.
 */
export function useCloseRest(args: {
  api: PurchasingRestApi;
  expected: ExpectedReceiptDetail;
  onClosed: (status: CloseExpectedReceiptRestResult['status']) => void;
}) {
  const t = useMessages();
  const { api, expected, onClosed } = args;
  const [closing] = useState(() => startRestClosing(expected));
  const [entries, setEntries] = useState<ReadonlyMap<string, RestLineEntry>>(new Map());
  const [problem, setProblem] = useState<ClosingProblem | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const { held, send, notJudgedWords } = useHeldCommand<CloseExpectedReceiptRestInput>();
  const command = held ?? closeRestBody(closing, completeChoices(entries));

  async function close() {
    if (command === null || isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      const answer = await send(command, (body) => api.closeExpectedReceiptRest(body));
      if (answer.ok) {
        onClosed(answer.result.status);
      } else {
        setProblem(problemOf(answer.failure, t));
      }
    } catch (error) {
      setProblem({ words: notJudgedWords(error), canReload: false });
    } finally {
      setIsBusy(false);
    }
  }

  return {
    lines: closing.lines,
    entryOf: (lineId: string) => entries.get(lineId) ?? EMPTY_ENTRY,
    setEntry: (lineId: string, entry: RestLineEntry) =>
      setEntries((current) => new Map(current).set(lineId, entry)),
    problem,
    isBusy,
    isLocked: isBusy || held !== null,
    canClose: command !== null && closing.lines.length > 0,
    close,
  };
}
