import { useCallback, useState } from 'react';
import {
  allocationErrors,
  issueAgainstRequestCommandSchema,
  materialRequestErrors,
  type IssueAgainstRequestCommand,
  type MaterialRequest,
  type ReservationRow,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { branchPlainDate, useHeldCommand, useIntentCommandId, useLoaded } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { expiredLotWords } from './expired-lot-words';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { MaterialRequestApi } from './material-request-api';

export type QuantityProblem = 'not_a_number' | 'too_much';

/** Why the typed quantity cannot be issued from a reservation holding `held`, or null when it can. */
function quantityProblem(typed: string, held: string): QuantityProblem | null {
  try {
    const quantity = parseDecimal(typed);
    if (!quantity.gt(0)) {
      return 'not_a_number';
    }
    return compareDecimal(typed, held) > 0 ? 'too_much' : null;
  } catch {
    // Text that is not a decimal is a mistake to show beside the box, not a failure.
    return 'not_a_number';
  }
}

export interface IssueSource {
  request: MaterialRequest;
  /** The reservations still holding stock, in the order the server sent them. */
  held: readonly ReservationRow[];
}

/** Reads the request and the stock held for it. */
export function useIssueSource(api: MaterialRequestApi, materialRequestId: string) {
  const load = useCallback(async (): Promise<IssueSource | null> => {
    const [request, reservations] = await Promise.all([
      api.request(materialRequestId),
      api.reservations(materialRequestId),
    ]);
    if (request === null) {
      return null;
    }
    return { request, held: reservations.rows.filter((row) => row.state === 'open') };
  }, [api, materialRequestId]);
  return useLoaded(load);
}

type Messages = ReturnType<typeof useMessages>;

function refusalWords(error: InventoryCommandFailure, t: Messages): string {
  if (error.code === allocationErrors.issueExceedsReservation.code) {
    return t('inventory.issue.error.exceedsReservation');
  }
  if (error.code === materialRequestErrors.requestNotOpen.code) {
    return t('inventory.issue.error.notOpen');
  }
  return expiredLotWords(error, t) ?? error.message;
}

/** A refusal that names one line of the command, such as `lines.0.quantity` or `lines[0].quantity`. */
export interface RefusedLine {
  reservationId: string;
  words: string;
}

function refusedLineOf(
  error: InventoryCommandFailure,
  command: IssueAgainstRequestCommand,
  words: string,
): RefusedLine | null {
  const index = error.field?.match(/^lines(?:\.|\[)(\d+)\b/)?.[1];
  const line = index === undefined ? undefined : command.lines[Number(index)];
  return line === undefined ? null : { reservationId: line.reservationId, words };
}

/** The lines the user ticked and the quantity typed for each. */
function useLineChoices(held: readonly ReservationRow[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});

  const quantityOf = (row: ReservationRow) => typed[row.reservationId] ?? row.reserved.value;
  const problemOf = (row: ReservationRow) => quantityProblem(quantityOf(row), row.reserved.value);
  const pickedRows = held.filter((row) => picked.has(row.reservationId));
  const canConfirm = pickedRows.length > 0 && pickedRows.every((row) => problemOf(row) === null);

  function toggle(reservationId: string) {
    const next = new Set(picked);
    if (!next.delete(reservationId)) {
      next.add(reservationId);
    }
    setPicked(next);
  }

  function setQuantity(reservationId: string, text: string) {
    setTyped({ ...typed, [reservationId]: text });
  }

  return { picked, pickedRows, quantityOf, problemOf, canConfirm, toggle, setQuantity };
}

/**
 * What the last send left to say: at the refused line when the table shows it, else above the
 * table. An issue sent again after a reload can name a reservation that has left the table.
 */
function useIssueNotice(shownRows: readonly ReservationRow[]) {
  const t = useMessages();
  const [failure, setFailure] = useState<string | null>(null);
  const [refusedLine, setRefusedLine] = useState<RefusedLine | null>(null);

  function showFailure(words: string | null) {
    setFailure(words);
    setRefusedLine(null);
  }

  function showRefusal(error: InventoryCommandFailure, command: IssueAgainstRequestCommand) {
    const words = refusalWords(error, t);
    const line = refusedLineOf(error, command, words);
    const isLineShown = shownRows.some((row) => row.reservationId === line?.reservationId);
    setRefusedLine(isLineShown ? line : null);
    setFailure(isLineShown ? null : words);
  }

  return { failure, refusedLine, showFailure, showRefusal };
}

/** The issue of this request whose result is not known: a part issue leaves room for a second one. */
const useHeldIssue = ({ materialRequestId }: MaterialRequest) =>
  useHeldCommand({
    place: `inventory.issue:${materialRequestId}`,
    schema: issueAgainstRequestCommandSchema,
  });

/** The chosen lines, and the one issue command that sends them. */
export function useIssueLines(api: MaterialRequestApi, source: IssueSource) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldIssue(source.request);
  const choices = useLineChoices(source.held);
  const { failure, refusedLine, showFailure, showRefusal } = useIssueNotice(source.held);
  const [isBusy, setIsBusy] = useState(false);
  const [isIssued, setIsIssued] = useState(false);

  function chosenCommand(): IssueAgainstRequestCommand | undefined {
    const lines = choices.pickedRows.map((row) => ({
      reservationId: row.reservationId,
      quantity: { value: choices.quantityOf(row), unit: row.reserved.unit },
    }));
    return issueAgainstRequestCommandSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(lines)),
      businessDate: branchPlainDate(new Date(), timeZone),
      materialRequestId: source.request.materialRequestId,
      lines,
    }).data;
  }

  async function confirm() {
    const command = held ?? chosenCommand();
    if (command === undefined) {
      showFailure(t('inventory.issue.error.invalid'));
      return;
    }
    showFailure(null);
    setIsBusy(true);
    try {
      await send(command, (sent) => api.issue(sent));
      ids.finish();
      setIsIssued(true);
    } catch (error) {
      if (error instanceof InventoryCommandFailure) {
        showRefusal(error, command);
        ids.finish();
      } else {
        showFailure(notJudgedWords(error));
      }
    } finally {
      setIsBusy(false);
    }
  }

  return {
    ...choices,
    failure,
    refusedLine,
    isBusy,
    isLocked: isBusy || held !== null,
    isIssued,
    confirm,
    offer,
    drop: () => {
      dropOffer();
      showFailure(null);
    },
  };
}
