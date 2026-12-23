import { useCallback, useState } from 'react';
import type { OpenOrderLine, OpenOrderLinePage } from '@loomtiq/contracts';
import { useIntentCommandId, usePagedLoad } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { packageProblemsOf, type ChosenLine, type PackageRules } from './declared-packages-logic';
import {
  commandProblems,
  noProblems,
  quantityProblemsOf,
  refusalProblems,
  saveBodyOf,
  type EntryProblems,
} from './new-expected-receipt-logic';
import type { PurchasingEntryApi } from './purchasing-read-api';
import type { EntryUnit } from './quantity-entry';
import { useReceiptDraft, type LineEntry } from './use-receipt-draft';
import { useSubmitExpectedReceipt, type SubmitOutcome } from './use-submit-expected-receipt';

const ORDER_LINE_PAGE_SIZE = 50;

const noOrderLines: OpenOrderLinePage = { rows: [], nextPageToken: null };

/** A mass unit a package weight may be typed in. */
export interface WeightUnit extends EntryUnit {
  name: string;
}

/** The weight units as the host reads them. Without them packages take no weights. */
export interface WeightUnitsRead {
  load: { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; units: readonly WeightUnit[] };
  retry: () => void;
}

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

/** The unit the clerk picked, or the first one. */
function weightUnitOf({ load }: WeightUnitsRead, pickedCode: string): WeightUnit | null {
  if (load.kind !== 'ready') {
    return null;
  }
  return load.units.find((unit) => unit.code === pickedCode) ?? load.units[0] ?? null;
}

/** The package types of the edition, and what packages are checked against. */
function usePackageRules(
  api: PurchasingEntryApi,
  weightUnits: WeightUnitsRead,
  pickedWeightUnitCode: string,
) {
  const loadTypes = useCallback(
    async () => ({ rows: (await api.packageTypes()).rows, nextPageToken: null }),
    [api],
  );
  const packageTypes = usePagedLoad(loadTypes);
  const packageRules: PackageRules = {
    weightUnit: weightUnitOf(weightUnits, pickedWeightUnitCode),
    packageTypes: packageTypes.state.kind === 'ready' ? packageTypes.state.rows : [],
  };
  return { packageTypes, packageRules };
}

function chosenLinesOf(
  orderLines: readonly OpenOrderLine[],
  entries: Readonly<Record<string, LineEntry>>,
): ChosenLine[] {
  return orderLines.flatMap((line) => {
    const entry = entries[line.purchaseOrderLineId];
    return entry === undefined ? [] : [{ line, ...entry }];
  });
}

export interface NewExpectedReceiptPorts {
  api: PurchasingEntryApi;
  weightUnits: WeightUnitsRead;
  /** The receipt is saved and submitted; the host goes back to the inbound board. */
  onSaved: () => void;
}

/** What the clerk has entered, the open orders to choose from, and the one press that saves and submits. */
export function useNewExpectedReceipt({ api, weightUnits, onSaved }: NewExpectedReceiptPorts) {
  const t = useMessages();
  const saveIds = useIntentCommandId();
  const [problems, setProblems] = useState<EntryProblems>(noProblems);
  const clearProblems = () => setProblems(noProblems);
  const draft = useReceiptDraft(clearProblems);
  const { suppliers, lines } = useOpenOrders(api, draft.header.supplierId);
  const { packageTypes, packageRules } = usePackageRules(api, weightUnits, draft.weightUnitCode);
  const sending = useSubmitExpectedReceipt(api);
  const orderLines = lines.state.kind === 'ready' ? lines.state.rows : [];
  const chosenLines = chosenLinesOf(orderLines, draft.entries);
  const quantityProblems = quantityProblemsOf(chosenLines, t);
  const packageProblems = packageProblemsOf(chosenLines, packageRules, t);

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
    const body = saveBodyOf(draft.header, chosenLines, packageRules);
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
    packageTypes,
    weightUnits,
    packageRules,
    chosenLines,
    lineProblems: { ...problems.lines, ...quantityProblems },
    packageProblems: { ...problems.packages, ...packageProblems },
    fieldProblems: problems.fields,
    generalProblem: problems.general,
    /** A quantity or a package breaks a rule the screen can check itself. */
    hasBrokenRule: Object.keys({ ...quantityProblems, ...packageProblems }).length > 0,
    sending,
    dropOffer: () => {
      sending.dropOffer();
      clearProblems();
    },
    saveAndSubmit,
  };
}

export type NewExpectedReceiptForm = ReturnType<typeof useNewExpectedReceipt>;
