import {
  inspectionRequestStates,
  worklistQuerySchema,
  worklistRowSchema,
  type WorklistPage,
  type WorklistRow,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  countUnitsOfRequests,
  findLotResultTimes,
  findStandardCodesOfRequests,
} from '../infra/inspection-queries';
import { JUDGED_STATE } from '../infra/disposition-repository';
import {
  countRequestsByState,
  selectRequests,
  type RequestRecord,
} from '../infra/worklist-queries';
import {
  findStockKeysOfRequests,
  type RequestStockKey,
} from '../infra/request-stock-key-repository';
import {
  findReceiptResults,
  receiptOf,
  receiptResultKey,
  type StoredReceiptResult,
} from '../infra/receipt-result-repository';
import { countEarlierRounds } from '../infra/round-queries';
import { parseQuery } from './parse-query';
import { lotsOf } from './request-lots';
import type { ItemVariantRecord, QualityPorts, StockPlace } from './ports';

/** Who reads, in which branch, and how master records are looked up. */
export interface QualityReader {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly branchId: string;
  readonly ports: Pick<
    QualityPorts,
    | 'lookupItems'
    | 'lookupSuppliers'
    | 'lookupVariants'
    | 'receivingFindings'
    | 'lookupStockPlaces'
    | 'lookupPeople'
    | 'listAssignees'
    | 'standards'
    | 'scoringMethods'
    | 'defectCatalogue'
  >;
}

export function inTenantScope<Result>(
  reader: QualityReader,
  run: (tx: AppDatabase) => Promise<Result>,
): Promise<Result> {
  return withScopedTransaction(reader.db, reader.auth, reader.resolver, run);
}

/** What the rows of one page show beside their own record, read once for the page. */
interface WorklistNames {
  readonly items: ReadonlyMap<string, { code: string; name: string }>;
  readonly suppliers: ReadonlyMap<string, { code: string; name: string }>;
  readonly variants: ReadonlyMap<string, ItemVariantRecord>;
  /** Undefined when the host reads no places. */
  readonly places: ReadonlyMap<string, StockPlace> | undefined;
  /** The keys of each request made of handling units; a request with none has no entry. */
  readonly unitKeys: ReadonlyMap<string, readonly RequestStockKey[]>;
  /** Units finished and in all, for each request that has an inspection. */
  readonly progress: ReadonlyMap<string, { unitsFinished: number; unitsTotal: number }>;
  /** The standard's code and label for each request that has an inspection. */
  readonly standards: ReadonlyMap<string, { code: string; label: string }>;
  readonly receiptResults: ReadonlyMap<string, StoredReceiptResult>;
  /** How many rounds of its lot came before each request; a first inspection has no entry. */
  readonly earlierRounds: ReadonlyMap<string, number>;
  /** When the lot result was stored, for each request that awaits its decision. */
  readonly waitingSince: ReadonlyMap<string, Date>;
  /** Display names of the people requests are given to. */
  readonly people: ReadonlyMap<string, string>;
}

/**
 * One row of the worklist. The slice has no due date, tenant standard, inspector or concession,
 * so those columns are fixed; the pack standard a started request uses is `inspectionStandard`.
 */
function worklistRowOf(record: RequestRecord, names: WorklistNames): WorklistRow {
  const item = names.items.get(record.itemId);
  const supplier = record.supplierId === null ? undefined : names.suppliers.get(record.supplierId);
  const keys = names.unitKeys.get(record.id);
  const lots = lotsOf(keys ?? []);
  const progress = names.progress.get(record.id);
  const inspectionStandard = names.standards.get(record.id);
  const receipt = receiptOf(record);
  return worklistRowSchema.parse({
    requestId: record.id,
    number: record.number,
    version: record.version,
    kind: record.kind,
    source: record.source,
    state: record.state,
    priority: record.priority,
    item: {
      id: record.itemId,
      code: item?.code ?? record.itemId,
      name: item?.name ?? record.itemId,
    },
    variant: variantRefOf(record, names.variants),
    supplier:
      record.supplierId === null
        ? null
        : {
            id: record.supplierId,
            code: supplier?.code ?? record.supplierId,
            name: supplier?.name ?? record.supplierId,
          },
    lot: { code: record.lotCode, quantity: { value: record.lotValue, unit: record.lotUnit } },
    // One lot is already named by `lot`.
    ...(lots.length > 1 ? { lots } : {}),
    dueDate: record.dueDate,
    isOverdue: false,
    concessionAsked: false,
    standard: null,
    inspector: null,
    assignee: assigneeOf(record, names.people),
    ...(names.places === undefined
      ? {}
      : {
          place: placeOf(keys?.map((key) => key.stockKeyId) ?? [record.stockKeyId], names.places),
        }),
    previousRequestId: record.previousRequestId,
    round: (names.earlierRounds.get(record.id) ?? 0) + 1,
    ...(keys === undefined ? {} : { unitCount: keys.length }),
    ...(progress === undefined ? {} : { inspection: progress }),
    ...(inspectionStandard === undefined ? {} : { inspectionStandard }),
    ...(receipt === null ? {} : { receipt }),
    receiptResult: receiptResultOf(record, names.receiptResults),
    decisionWaitingSince: names.waitingSince.get(record.id)?.toISOString() ?? null,
  });
}

/** The person a request is given to. The id stands in when the host does not know the name. */
function assigneeOf(
  record: RequestRecord,
  people: ReadonlyMap<string, string>,
): WorklistRow['assignee'] {
  if (record.assigneeId === null) {
    return null;
  }
  return { id: record.assigneeId, name: people.get(record.assigneeId) ?? record.assigneeId };
}

/** The names of the people these requests are given to. */
async function peopleOfRequests(
  tx: AppDatabase,
  reader: QualityReader,
  records: readonly RequestRecord[],
): Promise<ReadonlyMap<string, string>> {
  const personIds = [
    ...new Set(
      records.flatMap((record) => (record.assigneeId === null ? [] : [record.assigneeId])),
    ),
  ];
  if (personIds.length === 0) {
    return new Map();
  }
  return (await reader.ports.lookupPeople?.(tx, reader.branchId, personIds)) ?? new Map();
}

/** The variant's id stands in for its code and label when the host does not know it. */
function variantRefOf(
  { variantId }: RequestRecord,
  variants: ReadonlyMap<string, ItemVariantRecord>,
): WorklistRow['variant'] {
  if (variantId === null) {
    return null;
  }
  const variant = variants.get(variantId);
  return { id: variantId, code: variant?.code ?? variantId, label: variant?.label ?? variantId };
}

function receiptResultOf(
  record: RequestRecord,
  stored: ReadonlyMap<string, StoredReceiptResult>,
): WorklistRow['receiptResult'] {
  const receipt = receiptOf(record);
  if (receipt === null) {
    return null;
  }
  const found = stored.get(receiptResultKey(receipt));
  if (!found) {
    return null;
  }
  return {
    verdict: found.verdict,
    reasonCode: found.reasonCode,
    recordedAt: found.recordedAt.toISOString(),
    recordedBy: found.recordedBy,
  };
}

/** The one place all the keys share. Null when a key is unknown, the keys are in two places, or there is no key. */
function placeOf(stockKeyIds: readonly (string | null)[], places: ReadonlyMap<string, StockPlace>) {
  const found = stockKeyIds.map((stockKeyId) =>
    stockKeyId === null ? undefined : places.get(stockKeyId),
  );
  const [first] = found;
  if (!first || found.some((place) => place?.locationId !== first.locationId)) {
    return null;
  }
  return { locationId: first.locationId, code: first.code, name: first.name };
}

/** The code and label of the standard each started request uses. The code stands in for a label the pack no longer lists. */
async function standardLabelsOfRequests(
  tx: AppDatabase,
  reader: QualityReader,
  records: readonly RequestRecord[],
): Promise<ReadonlyMap<string, { code: string; label: string }>> {
  const codes = await findStandardCodesOfRequests(
    tx,
    records.map((record) => record.id),
  );
  const listed = reader.ports.standards?.() ?? [];
  const labels = new Map(listed.map((entry) => [entry.standard.code, entry.standard.label]));
  return new Map(
    [...codes].map(([requestId, code]) => [requestId, { code, label: labels.get(code) ?? code }]),
  );
}

async function variantsOfRequests(
  tx: AppDatabase,
  reader: QualityReader,
  records: readonly RequestRecord[],
): Promise<ReadonlyMap<string, ItemVariantRecord>> {
  const variantIds = new Set(
    records.flatMap(({ variantId }) => (variantId === null ? [] : [variantId])),
  );
  if (variantIds.size === 0) {
    return new Map();
  }
  return (await reader.ports.lookupVariants?.(tx, [...variantIds])) ?? new Map();
}

async function mastersOfRequests(
  tx: AppDatabase,
  reader: QualityReader,
  records: readonly RequestRecord[],
) {
  const itemIds = [...new Set(records.map((record) => record.itemId))];
  const supplierIds = [
    ...new Set(
      records.flatMap((record) => (record.supplierId === null ? [] : [record.supplierId])),
    ),
  ];
  return {
    items: await reader.ports.lookupItems(tx, itemIds),
    suppliers: await reader.ports.lookupSuppliers(tx, supplierIds),
    variants: await variantsOfRequests(tx, reader, records),
  };
}

export async function worklistRows(
  tx: AppDatabase,
  reader: QualityReader,
  records: readonly RequestRecord[],
): Promise<WorklistRow[]> {
  const { items, suppliers, variants } = await mastersOfRequests(tx, reader, records);
  const unitKeys = await findStockKeysOfRequests(
    tx,
    records.map((record) => record.id),
  );
  const progress = await countUnitsOfRequests(
    tx,
    records.map((record) => record.id),
  );
  const standards = await standardLabelsOfRequests(tx, reader, records);
  const earlierRounds = await countEarlierRounds(
    tx,
    records.flatMap(({ id, previousRequestId }) => (previousRequestId === null ? [] : [id])),
  );
  const receiptResults = await findReceiptResults(
    tx,
    reader.branchId,
    records.flatMap((record) => {
      const receipt = receiptOf(record);
      return receipt === null ? [] : [receipt];
    }),
  );
  const waitingSince = await findLotResultTimes(
    tx,
    records.filter((record) => record.state === JUDGED_STATE).map((record) => record.id),
  );
  const stockKeyIds = records.flatMap((record) =>
    (unitKeys.get(record.id) ?? [])
      .map((key) => key.stockKeyId)
      .concat(record.stockKeyId === null ? [] : [record.stockKeyId]),
  );
  const places = await reader.ports.lookupStockPlaces?.(tx, stockKeyIds);
  const people = await peopleOfRequests(tx, reader, records);
  return records.map((record) =>
    worklistRowOf(record, {
      items,
      suppliers,
      variants,
      places,
      people,
      unitKeys,
      progress,
      standards,
      earlierRounds,
      receiptResults,
      waitingSince,
    }),
  );
}

export async function readWorklist(
  reader: QualityReader,
  rawQuery: unknown,
): Promise<WorklistPage> {
  const query = parseQuery(worklistQuerySchema, rawQuery);
  const filter = {
    branchId: reader.branchId,
    ...(query.kind === undefined ? {} : { kind: query.kind }),
    ...(query.search === undefined ? {} : { search: query.search }),
    ...(query.dueTo === undefined ? {} : { dueTo: query.dueTo }),
    ...(query.standardCode === undefined ? {} : { standardCode: query.standardCode }),
    ...(query.receiptModule === undefined ? {} : { receiptModule: query.receiptModule }),
    ...(query.receiptType === undefined ? {} : { receiptType: query.receiptType }),
    ...(query.receiptId === undefined ? {} : { receiptId: query.receiptId }),
    byInspector: query.inspectorId !== undefined,
    ...(query.mine === true ? { mineUserId: reader.auth.userId } : {}),
  };
  return inTenantScope(reader, async (tx) => {
    const found = await selectRequests(tx, {
      ...filter,
      ...(query.state === undefined ? {} : { state: query.state }),
      ...(query.pageToken === undefined ? {} : { afterId: query.pageToken }),
      limit: query.pageSize + 1,
    });
    const page = found.slice(0, query.pageSize);
    const counts = await countRequestsByState(tx, filter);
    const last = page.at(-1);
    return {
      rows: await worklistRows(tx, reader, page),
      nextPageToken: found.length > query.pageSize && last ? last.id : null,
      countsByState: inspectionRequestStates.map((state) => ({
        state,
        count: counts.get(state) ?? 0,
      })),
    };
  });
}
