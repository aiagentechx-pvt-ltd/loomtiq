import { useCallback, useState } from 'react';
import {
  allocationErrors,
  issueAgainstRequestCommandSchema,
  materialRequestErrors,
  type MaterialRequest,
  type ReservationRow,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { branchPlainDate, useIntentCommandId, useLoaded } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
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

function failureWords(error: unknown, t: Messages): string {
  if (!(error instanceof InventoryCommandFailure)) {
    return t('inventory.issue.error.send');
  }
  if (error.code === allocationErrors.issueExceedsReservation.code) {
    return t('inventory.issue.error.exceedsReservation');
  }
  if (error.code === materialRequestErrors.requestNotOpen.code) {
    return t('inventory.issue.error.notOpen');
  }
  return error.message;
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

/** The chosen lines, and the one issue command that sends them. */
export function useIssueLines(api: MaterialRequestApi, source: IssueSource) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const choices = useLineChoices(source.held);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isIssued, setIsIssued] = useState(false);

  async function confirm() {
    const lines = choices.pickedRows.map((row) => ({
      reservationId: row.reservationId,
      quantity: { value: choices.quantityOf(row), unit: row.reserved.unit },
    }));
    const command = issueAgainstRequestCommandSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(lines)),
      businessDate: branchPlainDate(new Date(), timeZone),
      materialRequestId: source.request.materialRequestId,
      lines,
    });
    if (!command.success) {
      setFailure(t('inventory.issue.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await api.issue(command.data);
      ids.finish();
      setIsIssued(true);
    } catch (error) {
      setFailure(failureWords(error, t));
      if (error instanceof InventoryCommandFailure) {
        ids.finish();
      }
    } finally {
      setIsBusy(false);
    }
  }

  return { ...choices, failure, isBusy, isIssued, confirm };
}
