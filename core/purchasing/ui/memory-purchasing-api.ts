import {
  confirmGoodsReceiptSchema,
  discardGoodsReceiptDraftSchema,
  purchasingCommandErrors,
  purchasingMessages,
  recordUnloadingSchema,
  saveGoodsReceiptDraftSchema,
  type ConfirmGoodsReceiptInput,
  type DiscardGoodsReceiptDraftInput,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type GoodsReceiptLine,
  type GoodsReceiptResult,
  type InboundBoardPage,
  type InboundBoardQuery,
  type InboundBoardRow,
  type InboundSummary,
  type PackageLabels,
  type PurchaseOrderDetail,
  type PurchaseOrderListQuery,
  type PurchaseOrderPage,
  type RecordUnloadingInput,
  type SaveGoodsReceiptDraftInput,
  type WaitingCharge,
  type WaitingStatus,
  type WaitingStatusPage,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
// prettier-ignore
import { emptyOrderImportListRows, type MemoryImportCommitState } from './memory-purchasing-imports';
import { MemoryExpectedReceipts, type ExpectedReceiptState } from './memory-expected-receipts';
import { readApiForBoard } from './memory-purchasing-read-api';
import { recordUnloadingOn } from './memory-unloading';
import {
  applyReceivedProgress,
  approvalFailure,
  confirmDiscrepancyError,
  draftLineFromInput,
  fail,
  nextId,
  openDraftIdOf,
  personFor,
  type OpenLine,
  type Person,
} from './memory-receiving-helpers';
import { samplePackageLabels } from './package-labels-sample';
import type {
  PhotoUploadResult,
  PurchasingApi,
  PurchasingWriteResult,
  UnloadingWriteResult,
} from './purchasing-read-api';
import {
  createPurchasingReceivingSample,
  type PurchasingReceivingSample,
} from './purchasing-receiving-sample';
import { purchasingSample } from './purchasing-sample';

/** The sample branch's business date: the server stamps it in the real API. */
const SAMPLE_BUSINESS_DATE = '2026-12-01';

function resultOf(commandId: string, receipt: GoodsReceiptDetail): GoodsReceiptResult {
  return {
    commandId,
    goodsReceiptId: receipt.id,
    version: receipt.version,
    status: receipt.status,
    movementId: receipt.movementId,
    shortLifeWarnings: [],
  };
}

type ConfirmReceipt = { payloadKey: string; result: GoodsReceiptResult };

interface ReceivingState extends MemoryImportCommitState, ExpectedReceiptState {
  purchaseOrders: Map<string, PurchaseOrderDetail>;
  confirms: Map<string, ConfirmReceipt>;
  seq: { goods: number; line: number; discrepancy: number; movement: number };
  waitingStatus: WaitingStatus | null;
  waitingCharge: WaitingCharge | null;
}

export interface MemoryPurchasingApiOptions {
  currentUserId: string;
  canApprove?: boolean;
  sample?: PurchasingReceivingSample;
}

/**
 * In-memory purchasing API for receiving: tolerance, progress, D31 approval,
 * idempotent confirm, and the Q7 save and discrepancy rules.
 */
export class MemoryPurchasingApi extends MemoryExpectedReceipts implements PurchasingApi {
  private readonly boardRows: InboundBoardRow[];
  private readonly board: ReturnType<typeof readApiForBoard>;
  private readonly state: ReceivingState;
  private readonly actor: Person;
  private readonly canApprove: boolean;

  constructor(
    options: MemoryPurchasingApiOptions,
    state?: ReceivingState,
    boardRows?: InboundBoardRow[],
  ) {
    super();
    const sample = options.sample ?? createPurchasingReceivingSample();
    this.state = state ?? {
      expectedReceipts: new Map([
        [sample.expectedReceipt.id, structuredClone(sample.expectedReceipt)],
      ]),
      purchaseOrders: new Map([[sample.purchaseOrder.id, structuredClone(sample.purchaseOrder)]]),
      expectedReceiptCommands: new Map(),
      goodsReceipts: new Map(),
      confirms: new Map(),
      packingListCommits: new Map(),
      orderImportCommits: new Map(),
      orderListRows: emptyOrderImportListRows(),
      seq: { goods: 1, line: 1, discrepancy: 1, movement: 1 },
      waitingStatus: sample.waitingStatus,
      waitingCharge: sample.waitingCharge,
    };
    this.boardRows = boardRows ?? purchasingSample.map((row) => structuredClone(row));
    this.board = readApiForBoard(this.boardRows, this.state.orderListRows);
    this.bindImportCommits(this.state);
    this.bindExpectedReceipts(this.state);
    this.bindPackageWeights(sample, (id) => this.state.goodsReceipts.has(id));
    this.bindPackingListBoard(this.boardRows, (supplierId) => this.supplierOf(supplierId));
    this.canApprove = options.canApprove ?? false;
    this.actor = personFor(options.currentUserId);
    const { goodsReceipts } = this.state;
    this.bindPackageIssues({ sample, goodsReceipts, by: this.actor });
  }

  withActor(currentUserId: string, canApprove = false): MemoryPurchasingApi {
    return new MemoryPurchasingApi({ currentUserId, canApprove }, this.state, this.boardRows);
  }

  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage> {
    return this.board.inboundBoard(query);
  }

  inboundSummary(): Promise<InboundSummary> {
    return this.board.inboundSummary();
  }

  packageLabels(expectedReceiptId: string): Promise<PackageLabels | null> {
    const expected = this.state.expectedReceipts.get(expectedReceiptId);
    if (expected !== undefined) {
      return Promise.resolve(samplePackageLabels(expected.number));
    }
    return this.board.packageLabels(expectedReceiptId);
  }

  gatePassSheet = (expectedReceiptId: string) => this.board.gatePassSheet(expectedReceiptId);

  gatePassByCode = (code: string) => this.board.gatePassByCode(code);
  issueGatePass: PurchasingApi['issueGatePass'] = (command) => this.board.issueGatePass(command);

  expectedReceipt(id: string): Promise<ExpectedReceiptDetail | null> {
    const row = this.state.expectedReceipts.get(id);
    if (!row) return Promise.resolve(null);
    return Promise.resolve({
      ...structuredClone(row),
      openGoodsReceiptId: openDraftIdOf(this.state.goodsReceipts.values(), id),
    });
  }

  purchaseOrder(id: string): Promise<PurchaseOrderDetail | null> {
    const row = this.state.purchaseOrders.get(id);
    return Promise.resolve(row ? structuredClone(row) : null);
  }

  goodsReceipt(id: string): Promise<GoodsReceiptDetail | null> {
    const row = this.state.goodsReceipts.get(id);
    return Promise.resolve(row ? structuredClone(row) : null);
  }

  waitingStatus(expectedReceiptIds: readonly string[]): Promise<WaitingStatusPage> {
    const { waitingStatus } = this.state;
    if (!waitingStatus || !expectedReceiptIds.includes(waitingStatus.expectedReceiptId)) {
      return Promise.resolve({ rows: [] });
    }
    return Promise.resolve({ rows: [structuredClone(waitingStatus)] });
  }

  purchaseOrders(query: PurchaseOrderListQuery): Promise<PurchaseOrderPage> {
    return this.board.purchaseOrders(query);
  }

  async saveGoodsReceiptDraft(command: SaveGoodsReceiptDraftInput): Promise<PurchasingWriteResult> {
    const parsed = saveGoodsReceiptDraftSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(
        { code: 'WRITE-001', message: issue?.message ?? purchasingMessages.reasonRequired },
        issue?.path.join('.'),
      );
    }
    const input = parsed.data;
    const guard = this.saveGuard(input);
    if (guard) return guard;
    const built = this.buildDraft(input);
    if (!built.ok) return built;
    this.state.goodsReceipts.set(built.receipt.id, built.receipt);
    return {
      ok: true,
      receipt: resultOf(input.commandId, built.receipt),
    };
  }

  async confirmGoodsReceipt(command: ConfirmGoodsReceiptInput): Promise<PurchasingWriteResult> {
    const parsed = confirmGoodsReceiptSchema.safeParse(command);
    if (!parsed.success) {
      return fail({ code: 'WRITE-001', message: parsed.error.issues[0]?.message ?? 'Invalid.' });
    }
    const input = parsed.data;
    const confirmedLines = (input.shortLifeConfirmedLineIds ?? []).join(',');
    const key = `${input.commandId}:${input.goodsReceiptId}:${input.expectedVersion}:${input.businessDate}:${confirmedLines}`;
    const replay = this.state.confirms.get(input.commandId);
    if (replay) {
      return replay.payloadKey === key
        ? { ok: true, receipt: replay.result }
        : fail(purchasingCommandErrors.idempotencyConflict);
    }
    const receipt = this.state.goodsReceipts.get(input.goodsReceiptId);
    const ready = this.confirmReady(receipt, input.expectedVersion);
    if (ready) return ready;
    if (!receipt) return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    for (const line of receipt.lines) {
      const found = this.findOpenLine(line.purchaseOrderLineId);
      if (!found) return fail(purchasingCommandErrors.purchaseOrderLineClosed);
      applyReceivedProgress(found, line.acceptedQuantity);
    }
    return this.storeConfirmed(receipt, input.commandId, key);
  }

  async discardGoodsReceiptDraft(
    command: DiscardGoodsReceiptDraftInput,
  ): Promise<PurchasingWriteResult> {
    const parsed = discardGoodsReceiptDraftSchema.safeParse(command);
    if (!parsed.success) {
      return fail({ code: 'WRITE-001', message: parsed.error.issues[0]?.message ?? 'Invalid.' });
    }
    const input = parsed.data;
    const receipt = this.state.goodsReceipts.get(input.goodsReceiptId);
    if (!receipt) return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    if (receipt.version !== input.expectedVersion || receipt.status !== 'draft') {
      return fail({ code: 'WRITE-001', message: 'Only a draft goods receipt can be discarded.' });
    }
    const discarded = { ...receipt, version: receipt.version + 1, status: 'discarded' as const };
    this.state.goodsReceipts.set(discarded.id, discarded);
    return {
      ok: true,
      receipt: resultOf(input.commandId, discarded),
    };
  }

  uploadPhoto(file: File): Promise<PhotoUploadResult> {
    return Promise.resolve({ ok: true, photo: { id: crypto.randomUUID(), name: file.name } });
  }

  async recordUnloading(command: RecordUnloadingInput): Promise<UnloadingWriteResult> {
    const parsed = recordUnloadingSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(
        { code: 'WRITE-001', message: issue?.message ?? purchasingMessages.reasonRequired },
        issue?.path.join('.'),
      );
    }
    const receipt = this.state.goodsReceipts.get(parsed.data.goodsReceiptId);
    if (!receipt) return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    const recorded = recordUnloadingOn({
      receipt,
      input: parsed.data,
      by: this.actor,
      now: new Date(),
    });
    if (!recorded.ok) return recorded;
    this.state.goodsReceipts.set(receipt.id, recorded.receipt);
    return { ok: true, unloading: recorded.result };
  }

  private buildDraft(
    input: SaveGoodsReceiptDraftInput,
  ): { ok: false; failure: WriteFailureBody } | { ok: true; receipt: GoodsReceiptDetail } {
    const expected =
      input.expectedReceiptId === null
        ? undefined
        : this.state.expectedReceipts.get(input.expectedReceiptId);
    const existing = input.goodsReceiptId
      ? this.state.goodsReceipts.get(input.goodsReceiptId)
      : undefined;
    const lines: GoodsReceiptLine[] = [];
    for (const [index, lineInput] of input.lines.entries()) {
      const found = this.findOpenLine(lineInput.purchaseOrderLineId);
      if (!found) return fail(purchasingCommandErrors.purchaseOrderLineClosed, `lines.${index}`);
      lines.push(
        draftLineFromInput({
          lineInput,
          index,
          found,
          expected,
          nextDiscrepancy: () => this.state.seq.discrepancy++,
          nextLine: () => this.state.seq.line++,
        }),
      );
    }
    return {
      ok: true,
      receipt: {
        id: existing?.id ?? nextId(20, this.state.seq.goods++),
        number: null,
        version: (existing?.version ?? 0) + 1,
        status: 'draft',
        businessDate: SAMPLE_BUSINESS_DATE,
        supplier: expected?.supplier ?? this.supplierOf(input.supplierId),
        expectedReceiptId: input.expectedReceiptId,
        deliveryNoteRef: input.deliveryNoteRef,
        vehicleRef: input.vehicleRef,
        startedAt: existing?.startedAt ?? '2026-12-01T08:00:00.000Z',
        confirmedAt: null,
        createdBy: existing?.createdBy ?? this.actor,
        lastSavedBy: this.actor,
        needsApproval: lines.some((line) => line.needsApproval),
        movementId: null,
        unloading: existing?.unloading ?? {
          state: 'not_started',
          workedSeconds: 0,
          runningSince: null,
          events: [],
        },
        waitingCharge: null,
        photoFileIds: input.photoFileIds,
        note: input.note === undefined ? (existing?.note ?? null) : input.note,
        packageIssues: existing?.packageIssues ?? [],
        lines,
      },
    };
  }

  private storeConfirmed(
    receipt: GoodsReceiptDetail,
    commandId: string,
    key: string,
  ): PurchasingWriteResult {
    const movementId = nextId(60, this.state.seq.movement++);
    const confirmed: GoodsReceiptDetail = {
      ...receipt,
      number: `GRN-${String(this.state.seq.goods).padStart(4, '0')}`,
      version: receipt.version + 1,
      status: 'confirmed',
      confirmedAt: '2026-12-01T09:00:00.000Z',
      movementId,
      needsApproval: false,
      waitingCharge: structuredClone(this.state.waitingCharge),
    };
    this.state.goodsReceipts.set(confirmed.id, confirmed);
    const result = resultOf(commandId, confirmed);
    this.state.confirms.set(commandId, { payloadKey: key, result });
    return { ok: true, receipt: result };
  }

  private saveGuard(input: SaveGoodsReceiptDraftInput): PurchasingWriteResult | null {
    const expected =
      input.expectedReceiptId === null
        ? undefined
        : this.state.expectedReceipts.get(input.expectedReceiptId);
    if (input.expectedReceiptId !== null && !expected) {
      return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    }
    if (expected?.status === 'voided') return fail(purchasingCommandErrors.expectedReceiptVoided);
    const existing = input.goodsReceiptId
      ? this.state.goodsReceipts.get(input.goodsReceiptId)
      : undefined;
    if (input.expectedReceiptId !== null && !input.goodsReceiptId) {
      if (openDraftIdOf(this.state.goodsReceipts.values(), input.expectedReceiptId)) {
        return fail(purchasingCommandErrors.draftAlreadyOpen);
      }
    }
    if (input.goodsReceiptId && !existing) {
      return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    }
    if (existing && existing.version !== input.expectedVersion) {
      return fail({ code: 'WRITE-003', message: 'The record changed. Reload and try again.' });
    }
    if (existing && existing.status !== 'draft') {
      return fail({ code: 'WRITE-001', message: 'Only a draft goods receipt can be saved.' });
    }
    return null;
  }

  private confirmReady(
    receipt: GoodsReceiptDetail | undefined,
    expectedVersion: number,
  ): PurchasingWriteResult | null {
    if (!receipt) return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    if (receipt.version !== expectedVersion) {
      return fail({ code: 'WRITE-003', message: 'The record changed. Reload and try again.' });
    }
    if (receipt.status !== 'draft') {
      return fail({ code: 'WRITE-001', message: 'Only a draft goods receipt can be confirmed.' });
    }
    const discrepancyError = confirmDiscrepancyError(receipt);
    if (discrepancyError) return fail(discrepancyError);
    return approvalFailure(receipt, this.actor.id, this.canApprove);
  }

  private findOpenLine(purchaseOrderLineId: string): OpenLine | null {
    for (const order of this.state.purchaseOrders.values()) {
      if (order.status !== 'confirmed') continue;
      const line = order.lines.find((row) => row.lineId === purchaseOrderLineId);
      if (line?.status === 'open') return { order, line };
    }
    return null;
  }

  private supplierOf(supplierId: string): ExpectedReceiptDetail['supplier'] {
    for (const expected of this.state.expectedReceipts.values()) {
      if (expected.supplier.id === supplierId) return expected.supplier;
    }
    for (const order of this.state.purchaseOrders.values()) {
      if (order.supplier.id === supplierId) return order.supplier;
    }
    for (const row of this.boardRows) {
      if (row.supplier.id === supplierId) return row.supplier;
    }
    return { id: supplierId, code: 'SUP', name: 'Supplier' };
  }
}
