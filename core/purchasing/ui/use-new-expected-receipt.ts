import { useCallback, useState } from 'react';
import type { OpenOrderLine, OpenOrderLinePage } from '@loomtiq/contracts';
import { useIntentCommandId, usePagedLoad } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  blankReceiptHeader,
  commandProblems,
  noProblems,
  prefilledQuantity,
  quantityProblemsOf,
  refusalProblems,
  saveBodyOf,
  type ChosenLine,
  type ChosenQuantities,
  type EntryProblems,
  type ReceiptHeader,
} from './new-expected-receipt-logic';
import type { PurchasingEntryApi } from './purchasing-read-api';
import { useSubmitExpectedReceipt, type SubmitOutcome } from './use-submit-expected-receipt';

const ORDER_LINE_PAGE_SIZE = 50;

const noOrderLines: OpenOrderLinePage = { rows: [], nextPageToken: null };

/** The suppliers with open order lines, and the open lines of the chosen one. */
function useOpenOrders(api: PurchasingEntryApi, supplierId: string) {
  const loadSuppliers = useCallback(
    async () => ({ rows: (await api.openOrderSuppliers()).rows, nextPageToken: null }),
    [api],
  );
  const loadLines = useCallback(
    (pageToken: string | undefined) =>
      supplierId === ''
        ? Promise.resolve(noOrderLines)
        : api.openOrderLines({ supplierId, pageSize: ORDER_LINE_PAGE_SIZE, pageToken }),
    [api, supplierId],
  );
  const suppliers = usePagedLoad(loadSuppliers);
  const lines = usePagedLoad(loadLines);
  return { suppliers, lines };
}

/** What the clerk has typed. A changed supplier starts with no line chosen. */
function useReceiptDraft(onEdit: () => void) {
  const [header, setHeader] = useState<ReceiptHeader>(blankReceiptHeader);
  const [quantities, setQuantities] = useState<ChosenQuantities>({});

  function changeQuantity(line: OpenOrderLine, typed: string) {
    onEdit();
    setQuantities((before) => ({ ...before, [line.purchaseOrderLineId]: typed }));
  }

  return {
    header,
    quantities,
    changeHeader: (edit: Partial<ReceiptHeader>) => {
      onEdit();
      setHeader((before) => ({ ...before, ...edit }));
      if (edit.supplierId !== undefined) {
        setQuantities({});
      }
    },
    changeQuantity,
    choose: (line: OpenOrderLine) => {
      changeQuantity(line, prefilledQuantity(line));
    },
    leaveOut: (line: OpenOrderLine) => {
      onEdit();
      setQuantities((before) =>
        Object.fromEntries(
          Object.entries(before).filter(([lineId]) => lineId !== line.purchaseOrderLineId),
        ),
      );
    },
  };
}

function chosenLinesOf(
  orderLines: readonly OpenOrderLine[],
  quantities: ChosenQuantities,
): ChosenLine[] {
  return orderLines.flatMap((line) => {
    const typed = quantities[line.purchaseOrderLineId];
    return typed === undefined ? [] : [{ line, typed }];
  });
}

/** What the clerk has entered, the open orders to choose from, and the one press that saves and submits. */
export function useNewExpectedReceipt(api: PurchasingEntryApi, onSaved: () => void) {
  const t = useMessages();
  const saveIds = useIntentCommandId();
  const [problems, setProblems] = useState<EntryProblems>(noProblems);
  const clearProblems = () => setProblems(noProblems);
  const draft = useReceiptDraft(clearProblems);
  const { suppliers, lines } = useOpenOrders(api, draft.header.supplierId);
  const sending = useSubmitExpectedReceipt(api);
  const orderLines = lines.state.kind === 'ready' ? lines.state.rows : [];
  const chosenLines = chosenLinesOf(orderLines, draft.quantities);
  const quantityProblems = quantityProblemsOf(chosenLines, t);

  function showOutcome(outcome: SubmitOutcome) {
    if (outcome.kind === 'submitted') {
      onSaved();
    } else if (outcome.kind === 'refused') {
      const refused = { command: outcome.command, isOnForm: chosenLines.length > 0 };
      setProblems(refusalProblems(outcome.failure, refused, t));
    } else {
      setProblems({ ...noProblems, general: outcome.words });
    }
  }

  async function saveAndSubmit() {
    clearProblems();
    if (sending.held !== null) {
      showOutcome(await sending.sendAgain(sending.held));
      return;
    }
    const body = saveBodyOf(draft.header, chosenLines);
    const command = { commandId: saveIds.commandIdFor(JSON.stringify(body)), ...body };
    const found = commandProblems(command, t);
    if (found === null) {
      showOutcome(await sending.submit(command));
    } else {
      setProblems(found);
    }
  }

  return {
    ...draft,
    suppliers,
    lines,
    lineProblems: { ...problems.lines, ...quantityProblems },
    fieldProblems: problems.fields,
    generalProblem: problems.general,
    hasQuantityProblem: Object.keys(quantityProblems).length > 0,
    sending,
    dropOffer: () => {
      sending.dropOffer();
      clearProblems();
    },
    saveAndSubmit,
  };
}

export type NewExpectedReceiptForm = ReturnType<typeof useNewExpectedReceipt>;
