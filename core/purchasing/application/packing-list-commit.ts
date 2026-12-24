import { assertPermission, permissionKey } from '@loomtiq/auth';
import {
  commitPackingListSchema,
  packingListCommitResultSchema,
  packingListErrors,
  purchasingCommandErrors,
  type CommitPackingListInput,
  type PackingListCommitResult,
  type PackingListPreview,
  type PackingListRow,
} from '@loomtiq/contracts';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { deriveCommandId, executeCommand, type WriteCaller } from '@loomtiq/write';
import { expectedReceiptEdit } from '../domain/permissions';
import { findExpectedReceiptOutcome } from '../infra/expected-receipt-repository';
import { saveExpectedReceiptCommand, submitExpectedReceiptCommand } from './expected-receipt';
import { PurchasingRefusal, invalid, refuseWith } from './errors';
import type { PurchasingCommandOptions } from './options';
import type { PackingListDeclaredPackage } from './packing-list-package-rows';
import { previewPackingListForCommit } from './packing-list-preview';
import { parseQuery, readInScope, type PurchasingReadCaller } from './read-support';

const PACKING_LIST_SOURCE = 'packing_list_file';
const FIRST_VERSION = 1;

function saveLinesOf(
  readyRows: readonly PackingListRow[],
  readyPackages: ReadonlyMap<number, PackingListDeclaredPackage>,
) {
  const byLine = new Map<string, PackingListRow[]>();
  for (const row of readyRows) {
    if (row.purchaseOrderLineId === null || row.quantity === null) continue;
    byLine.set(row.purchaseOrderLineId, [...(byLine.get(row.purchaseOrderLineId) ?? []), row]);
  }
  return [...byLine.entries()].map(([lineId, group]) => {
    const unit = group[0]?.quantity?.unit;
    if (unit === undefined) throw new Error(`Ready packages for line ${lineId} have no unit.`);
    const total = group.reduce((sum, row) => addDecimal(sum, row.quantity?.value ?? '0'), '0');
    return {
      purchaseOrderLineId: lineId,
      quantity: { value: plainString(parseDecimal(total)), unit },
      supplierLotCode: null,
      units: group.map((row) => {
        const declared = readyPackages.get(row.rowNumber);
        if (declared === undefined) {
          throw new Error(`Ready row ${row.rowNumber} has no declared package.`);
        }
        return declared;
      }),
    };
  });
}

function assertCommitable(preview: PackingListPreview, commandId: string): string {
  const refused = preview.rows.filter((row) => row.outcome === 'refused');
  if (refused.length > 0 || preview.readyCount === 0) {
    throw new PurchasingRefusal(
      packingListErrors.rowsRefused,
      refused.map((row) => ({ field: `rows.${row.rowNumber}`, detail: row.issues[0]?.code })),
    );
  }
  if (preview.commandId === null || commandId !== preview.commandId) {
    throw invalid('commandId', 'The command id must be the one the preview derived.');
  }
  if (preview.supplierDocumentNumber === null) {
    throw new PurchasingRefusal(packingListErrors.documentMissing, [
      { field: 'supplierDocumentNumber' },
    ]);
  }
  return preview.supplierDocumentNumber;
}

/** The save commits before the submit is checked, so a refused submit would leave a draft behind. */
async function assertMaySubmit(writer: WriteCaller): Promise<void> {
  assertPermission({
    catalogue: writer.catalogue,
    granted: writer.granted,
    permission: permissionKey(expectedReceiptEdit),
    auth: writer.auth,
    scope: await writer.resolver.resolve(writer.auth),
  });
}

async function saveAndSubmit(args: {
  readonly writer: WriteCaller;
  readonly options: PurchasingCommandOptions;
  readonly request: CommitPackingListInput;
  readonly document: string;
  readonly documentDate: string | null;
  readonly replaces: string | null;
  readonly lines: ReturnType<typeof saveLinesOf>;
}): Promise<string> {
  const saved = await executeCommand(args.writer, saveExpectedReceiptCommand(args.options), {
    commandId: args.request.commandId,
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: args.request.supplierId,
    expectedArrivalDate: args.request.expectedArrivalDate,
    supplierDocumentRef: args.document,
    ...(args.documentDate === null ? {} : { supplierDocumentDate: args.documentDate }),
    vehicleRef: args.request.vehicleRef,
    replaces: args.replaces,
    source: { systemKey: PACKING_LIST_SOURCE, externalId: args.document },
    lines: args.lines,
  });
  await executeCommand(args.writer, submitExpectedReceiptCommand(args.options), {
    commandId: deriveCommandId(args.request.commandId, 'submit'),
    expectedReceiptId: saved.data.expectedReceiptId,
    expectedVersion: FIRST_VERSION,
  });
  return saved.data.expectedReceiptId;
}

/** The number to report. A replayed import may name a receipt that was voided since: refuse that. */
async function importedNumberOf(
  reader: PurchasingReadCaller,
  expectedReceiptId: string,
): Promise<string> {
  const outcome = await readInScope(reader, (tx) =>
    findExpectedReceiptOutcome(tx, expectedReceiptId),
  );
  if (outcome?.status === 'voided') {
    refuseWith(
      purchasingCommandErrors.expectedReceiptVoided,
      'commandId',
      outcome.number ?? expectedReceiptId,
    );
  }
  if (!outcome?.number) {
    throw new Error(`Expected receipt ${expectedReceiptId} was submitted without a number.`);
  }
  return outcome.number;
}

/** Saves and submits one expected receipt from a packing list; save and submit are separate transactions. */
export async function commitPackingList(args: {
  readonly reader: PurchasingReadCaller;
  readonly writer: WriteCaller;
  readonly options: PurchasingCommandOptions;
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}): Promise<PackingListCommitResult> {
  await assertMaySubmit(args.writer);
  const request = parseQuery(commitPackingListSchema, args.payload);
  const { preview, replaces, documentDate, readyPackages } = await previewPackingListForCommit(
    args.reader,
    { payload: request, fileBytes: args.fileBytes },
  );
  const document = assertCommitable(preview, request.commandId);
  const expectedReceiptId = await saveAndSubmit({
    writer: args.writer,
    options: args.options,
    request,
    document,
    documentDate,
    replaces,
    lines: saveLinesOf(
      preview.rows.filter((row) => row.outcome === 'ready'),
      readyPackages,
    ),
  });
  return packingListCommitResultSchema.parse({
    commandId: request.commandId,
    expectedReceiptId,
    number: await importedNumberOf(args.reader, expectedReceiptId),
  });
}
