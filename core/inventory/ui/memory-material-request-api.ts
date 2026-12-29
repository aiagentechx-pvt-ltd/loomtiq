import { compareDecimal, addDecimal, subtractDecimal } from '@loomtiq/decimal';
import { memoryPage } from '@loomtiq/ui/form';
import {
  allocationErrors,
  documentHistoryLimits,
  materialRequestErrors,
  raiseMaterialRequestCommandSchema,
  type AllocateCommand,
  type AllocateResult,
  type AllocationBoardPage,
  type AllocationBoardQuery,
  type AllocationBoardRow,
  type AllocationBoardSummary,
  type AllocationHoldPage,
  type AllocationHoldQuery,
  type AllocationProposal,
  type AllocationProposalQuery,
  type CoverageKind,
  type DocumentHistoryPage,
  type IssueAgainstRequestCommand,
  type IssueAgainstRequestResult,
  type MaterialRequest,
  type MaterialRequestListQuery,
  type MaterialRequestPage,
  type Quantity,
  type RaiseMaterialRequestCommand,
  type RaiseMaterialRequestResult,
  type ReleaseReservationsCommand,
  type ReleaseReservationsResult,
  type RequestableItemPage,
  type RequestableItemQuery,
  type RequestReservations,
  type ReservationRow,
} from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { memoryHolds } from './memory-allocation-holds';
import type { MaterialRequestApi } from './material-request-api';
import {
  materialRequestSample,
  materialRequestSampleId,
  type MaterialRequestSample,
  type MaterialRequestSampleStock,
} from './material-request-sample';

type RequestLine = MaterialRequest['lines'][number];
type ProposalLine = AllocationProposal['lines'][number];

const allocationPolicy = { id: 'oldest_first', version: 1 } as const;
const windowDays = { next_7_days: 7, next_14_days: 14, all: null } as const;
const millisecondsPerDay = 24 * 60 * 60 * 1000;
const requestNumberDigits = 5;
const invalidCommandCode = 'invalid_command';

const isZero = (value: string) => compareDecimal(value, '0') === 0;
const smaller = (left: string, right: string) => (compareDecimal(left, right) <= 0 ? left : right);

function withUnit(value: string, unit: string): Quantity {
  return { value, unit };
}

function addDays(businessDate: string, days: number): string {
  const moved = new Date(Date.parse(businessDate) + days * millisecondsPerDay);
  return moved.toISOString().slice(0, 10);
}

/** Runs a refusal-throwing step so the caller sees a rejected promise, as with the HTTP client. */
function settle<Result>(run: () => Result): Promise<Result> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/**
 * In-memory requests, stock and reservations that change the way the server's would. Retries are not
 * deduplicated. A raised request takes the next number but is not added to the list.
 */
export class MemoryMaterialRequestApi implements MaterialRequestApi {
  private requestList: MaterialRequest[];
  private readonly stock: MaterialRequestSampleStock[];
  private reservationList: ReservationRow[] = [];
  private nextId = 1;
  private raisedCount: number;

  constructor(private readonly sample: MaterialRequestSample = materialRequestSample) {
    this.requestList = structuredClone([...sample.requests]);
    this.stock = structuredClone([...sample.stock]);
    this.raisedCount = sample.requests.length;
  }

  requests(query: MaterialRequestListQuery): Promise<MaterialRequestPage> {
    const found = this.requestList.filter(
      (request) => query.state === undefined || request.state === query.state,
    );
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }

  request(materialRequestId: string): Promise<MaterialRequest | null> {
    const found = this.requestList.find(
      (request) => request.materialRequestId === materialRequestId,
    );
    return Promise.resolve(found ?? null);
  }

  reservations(materialRequestId: string): Promise<RequestReservations> {
    const lineIds = this.requestList
      .find((request) => request.materialRequestId === materialRequestId)
      ?.lines.map((line) => line.lineId);
    const rows = this.reservationList.filter((row) => lineIds?.includes(row.requestLineId));
    return Promise.resolve({ rows });
  }

  board(query: AllocationBoardQuery): Promise<AllocationBoardPage> {
    return Promise.resolve(memoryPage(this.boardRows(query.window), query.pageToken, query.pageSize));
  }
  holds(query: AllocationHoldQuery): Promise<AllocationHoldPage> {
    const requestOf = (lineId: string) => this.lineOf(lineId).request;
    return Promise.resolve(memoryHolds(this.reservationList, requestOf, query));
  }

  boardSummary(window: AllocationBoardQuery['window']): Promise<AllocationBoardSummary> {
    const coverages = this.boardRows(window).map((row) => row.coverage);
    const count = (...kinds: CoverageKind[]) =>
      coverages.filter((coverage) => kinds.includes(coverage)).length;
    return Promise.resolve({
      businessDate: this.sample.businessDate,
      linesInWindow: coverages.length,
      fullyCovered: count('allocated', 'can_allocate'),
      coveredAfterInspection: count('waiting_on_inspection'),
      short: count('short'),
    });
  }

  proposal(query: AllocationProposalQuery): Promise<AllocationProposal> {
    return Promise.resolve({
      lines: query.requestLineIds.map((lineId) => this.proposalLine(lineId)),
    });
  }

  allocate(command: AllocateCommand): Promise<AllocateResult> {
    const lines = command.requestLineIds.map((requestLineId) => {
      const proposed = this.proposalLine(requestLineId);
      const taken = proposed.taken.map((candidate) => this.reserve(requestLineId, candidate));
      return { requestLineId, policy: proposed.policy, taken, short: proposed.short };
    });
    return Promise.resolve({ commandId: command.commandId, lines });
  }

  release(command: ReleaseReservationsCommand): Promise<ReleaseReservationsResult> {
    return settle(() => this.releaseNow(command));
  }

  private releaseNow(command: ReleaseReservationsCommand): ReleaseReservationsResult {
    const open = command.reservationIds.map((reservationId) => this.openReservation(reservationId));
    const released = open.map((row) => {
      this.changeReservation(row, {
        reserved: withUnit('0', row.reserved.unit),
        released: row.reserved,
        state: 'released',
      });
      this.changeStock(row.stockKeyId, addDecimal, row.reserved.value);
      this.changeAllocated(row.requestLineId, subtractDecimal, row.reserved.value);
      return { reservationId: row.reservationId, quantity: row.reserved };
    });
    return { commandId: command.commandId, released };
  }

  issue(command: IssueAgainstRequestCommand): Promise<IssueAgainstRequestResult> {
    return settle(() => this.issueNow(command));
  }

  private issueNow(command: IssueAgainstRequestCommand): IssueAgainstRequestResult {
    const request = this.requestList.find(
      (row) => row.materialRequestId === command.materialRequestId,
    );
    if (request?.state !== 'open') {
      throw this.refusal(materialRequestErrors.requestNotOpen, 'materialRequestId');
    }
    const checked = command.lines.map((line) => ({
      quantity: line.quantity.value,
      row: this.openReservation(line.reservationId),
    }));
    if (checked.some(({ quantity, row }) => compareDecimal(quantity, row.reserved.value) > 0)) {
      throw this.refusal(allocationErrors.issueExceedsReservation, 'lines');
    }
    const movementId = this.newId('movement');
    const lines = checked.map(({ quantity, row }) => {
      const left = subtractDecimal(row.reserved.value, quantity);
      this.changeReservation(row, {
        reserved: withUnit(left, row.reserved.unit),
        consumed: withUnit(addDecimal(row.consumed.value, quantity), row.reserved.unit),
        state: isZero(left) ? 'consumed' : 'open',
      });
      this.changeAllocated(row.requestLineId, subtractDecimal, quantity);
      this.changeIssued(row.requestLineId, quantity);
      return {
        reservationId: row.reservationId,
        lineId: this.newId('movement'),
        fromStockKeyId: row.stockKeyId,
        toStockKeyId: this.newId('stock'),
      };
    });
    const requestState =
      this.requestList.find((row) => row.materialRequestId === command.materialRequestId)?.state ??
      request.state;
    return { commandId: command.commandId, movementId, requestState, lines };
  }

  raise(command: RaiseMaterialRequestCommand): Promise<RaiseMaterialRequestResult> {
    return settle(() => this.raiseNow(command));
  }

  private raiseNow(command: RaiseMaterialRequestCommand): RaiseMaterialRequestResult {
    const checked = raiseMaterialRequestCommandSchema.safeParse(command);
    if (!checked.success) {
      const [issue] = checked.error.issues;
      throw this.refusal(
        { code: invalidCommandCode, message: issue?.message ?? 'The request is not valid.' },
        issue?.path.join('.') ?? 'command',
      );
    }
    this.raisedCount += 1;
    return {
      commandId: checked.data.commandId,
      materialRequestId: this.newId('request'),
      number: `MR-${String(this.raisedCount).padStart(requestNumberDigits, '0')}`,
      lineIds: checked.data.lines.map(() => this.newId('line')),
    };
  }

  requestableItems(query: RequestableItemQuery): Promise<RequestableItemPage> {
    const search = query.search?.toLowerCase();
    const found = this.sample.items.filter(
      (item) =>
        search === undefined ||
        item.code.toLowerCase().includes(search) ||
        item.name.toLowerCase().includes(search),
    );
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }

  private refusal(refusal: { code: string; message: string }, field: string) {
    return new InventoryCommandFailure({ ...refusal, field });
  }

  private newId(kind: 'line' | 'movement' | 'request' | 'reservation' | 'stock'): string {
    this.nextId += 1;
    return materialRequestSampleId(kind, 1000 + this.nextId);
  }

  private lineOf(requestLineId: string): { request: MaterialRequest; line: RequestLine } {
    for (const request of this.requestList) {
      const line = request.lines.find((candidate) => candidate.lineId === requestLineId);
      if (line) {
        return { request, line };
      }
    }
    throw new Error(`The sample has no request line ${requestLineId}.`);
  }

  private updateLine(requestLineId: string, change: (line: RequestLine) => RequestLine): void {
    const { request, line } = this.lineOf(requestLineId);
    const lines = request.lines.map((candidate) => (candidate === line ? change(line) : candidate));
    const closed = lines.every((candidate) => isZero(candidate.open.value));
    const updated: MaterialRequest = {
      ...request,
      lines,
      state: closed ? 'closed' : request.state,
    };
    this.requestList = this.requestList.map((candidate) =>
      candidate === request ? updated : candidate,
    );
  }

  private changeAllocated(
    requestLineId: string,
    step: (left: string, right: string) => string,
    value: string,
  ): void {
    this.updateLine(requestLineId, (line) => ({
      ...line,
      allocated: withUnit(step(line.allocated.value, value), line.allocated.unit),
    }));
  }

  private changeIssued(requestLineId: string, value: string): void {
    this.updateLine(requestLineId, (line) => ({
      ...line,
      issued: withUnit(addDecimal(line.issued.value, value), line.issued.unit),
      open: withUnit(subtractDecimal(line.open.value, value), line.open.unit),
    }));
  }

  private changeStock(
    stockKeyId: string,
    step: (left: string, right: string) => string,
    value: string,
  ): void {
    const stock = this.stock.find((row) => row.stockKeyId === stockKeyId);
    if (stock) {
      stock.free = withUnit(step(stock.free.value, value), stock.free.unit);
    }
  }

  private changeReservation(row: ReservationRow, change: Partial<ReservationRow>): void {
    this.reservationList = this.reservationList.map((candidate) =>
      candidate === row ? { ...row, ...change } : candidate,
    );
  }

  private openReservation(reservationId: string): ReservationRow {
    const row = this.reservationList.find((candidate) => candidate.reservationId === reservationId);
    if (row?.state !== 'open') {
      throw this.refusal(allocationErrors.reservationNotOpen, 'reservationIds');
    }
    return row;
  }

  private freeStock(itemId: string, waiting: boolean): MaterialRequestSampleStock[] {
    return this.stock.filter(
      (row) => row.itemId === itemId && row.waiting === waiting && !isZero(row.free.value),
    );
  }

  /** Stock still to cover: what is open, less what is already held. */
  private toCover(line: RequestLine): string {
    return subtractDecimal(line.open.value, line.allocated.value);
  }

  private proposalLine(requestLineId: string): ProposalLine {
    const { line } = this.lineOf(requestLineId);
    const unit = line.open.unit;
    let short = this.toCover(line);
    const taken = [];
    for (const row of this.freeStock(line.item.id, false)) {
      const value = smaller(short, row.free.value);
      if (!isZero(value)) {
        taken.push({
          stockKeyId: row.stockKeyId,
          location: row.location,
          quantity: withUnit(value, unit),
        });
        short = subtractDecimal(short, value);
      }
    }
    const skipped = this.freeStock(line.item.id, true).map((row) => ({
      stockKeyId: row.stockKeyId,
      location: row.location,
      quantity: row.free,
      reason: 'not_issuable_place' as const,
    }));
    return {
      requestLineId,
      policy: allocationPolicy,
      need: withUnit(this.toCover(line), unit),
      taken,
      skipped,
      short: withUnit(short, unit),
    };
  }

  private reserve(requestLineId: string, candidate: ProposalLine['taken'][number]) {
    const { line } = this.lineOf(requestLineId);
    const reservationId = this.newId('reservation');
    this.reservationList = [
      ...this.reservationList,
      {
        reservationId,
        requestLineId,
        item: line.item,
        stockKeyId: candidate.stockKeyId,
        location: candidate.location,
        reserved: candidate.quantity,
        consumed: withUnit('0', candidate.quantity.unit),
        released: withUnit('0', candidate.quantity.unit),
        state: 'open',
        policy: allocationPolicy,
        reservedAt: `${this.sample.businessDate}T09:00:00.000Z`,
        reservedBy: { id: materialRequestSampleId('user', 1), name: 'Planner' },
      },
    ];
    this.changeStock(candidate.stockKeyId, subtractDecimal, candidate.quantity.value);
    this.changeAllocated(requestLineId, addDecimal, candidate.quantity.value);
    return { reservationId, ...candidate };
  }
  private boardRows(window: AllocationBoardQuery['window']): AllocationBoardRow[] {
    const days = windowDays[window];
    const lastDay = days === null ? null : addDays(this.sample.businessDate, days);
    return this.requestList
      .filter(
        (request) => request.state === 'open' && (lastDay === null || request.neededBy <= lastDay),
      )
      .flatMap((request) =>
        request.lines
          .filter((line) => !isZero(line.open.value))
          .map((line) => this.boardRow(request, line)),
      );
  }

  private boardRow(request: MaterialRequest, line: RequestLine): AllocationBoardRow {
    const unit = line.open.unit;
    const toCover = this.toCover(line);
    const sum = (waiting: boolean) =>
      this.freeStock(line.item.id, waiting).reduce(
        (total, row) => addDecimal(total, row.free.value),
        '0',
      );
    const available = smaller(toCover, sum(false));
    const waiting = smaller(subtractDecimal(toCover, available), sum(true));
    const gap = subtractDecimal(subtractDecimal(toCover, available), waiting);
    return {
      requestLineId: line.lineId,
      materialRequestId: request.materialRequestId,
      number: request.number,
      forDocument: request.forDocument,
      neededBy: request.neededBy,
      item: line.item,
      need: line.open,
      allocated: line.allocated,
      availableToAllocate: withUnit(available, unit),
      waitingOnInspection: withUnit(waiting, unit),
      gap: withUnit(gap, unit),
      coverage: coverageOf({ toCover, waiting, gap }),
      // Naming the policy is #1841. Until then a board row has none.
      policyName: null,
    };
  }

  history(materialRequestId: string, pageToken?: string): Promise<DocumentHistoryPage> {
    const rows = this.sample.history[materialRequestId] ?? [];
    return Promise.resolve(memoryPage(rows, pageToken, documentHistoryLimits.pageSizeDefault));
  }
}

function coverageOf(amounts: { toCover: string; waiting: string; gap: string }): CoverageKind {
  if (isZero(amounts.toCover)) {
    return 'allocated';
  }
  if (!isZero(amounts.gap)) {
    return 'short';
  }
  return isZero(amounts.waiting) ? 'can_allocate' : 'waiting_on_inspection';
}
