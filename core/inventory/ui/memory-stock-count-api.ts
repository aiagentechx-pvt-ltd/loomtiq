import { subtractDecimal } from '@loomtiq/decimal';
import { memoryPage } from '@loomtiq/ui/form';
import {
  stockCountErrors,
  stockCountLimits,
  stockCountRowSchema,
  stockCountSheetSchema,
  type CancelStockCountCommand,
  type FinishCountingCommand,
  type OpenStockCountCommand,
  type OpenStockCountResult,
  type PostStockCountCommand,
  type PostStockCountResult,
  type RecordCountedQuantitiesCommand,
  type RecordCountedQuantitiesResult,
  type StockCountChangeResult,
  type StockCountListQuery,
  type StockCountPage,
  type StockCountReview,
  type StockCountRow,
  type StockCountSheet,
} from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';
import {
  buildStockCount,
  stockCountSample,
  stockCountSampleId,
  varianceLines,
  type StockCountSample,
} from './stock-count-sample';

type CountState = StockCountReview['state'];

const unfinishedStates: readonly CountState[] = ['counting', 'review'];
const idOffset = 10_000;

/** Runs a refusal-throwing step so the caller sees a rejected promise, as with the HTTP client. */
function settle<Result>(run: () => Result): Promise<Result> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function withTotals(count: StockCountReview): StockCountReview {
  return {
    ...count,
    lineCount: count.lines.length,
    countedLineCount: count.lines.filter((line) => line.counted !== null).length,
    varianceLineCount: varianceLines(count.lines).length,
  };
}

function changeResult(count: StockCountReview, commandId: string): StockCountChangeResult {
  return {
    commandId,
    stockCountId: count.stockCountId,
    state: count.state,
    version: count.version,
  };
}

/**
 * In-memory counts that move through the states the server's would: counting, review, then posted
 * or cancelled (the states of the contract, kept here so the ui project imports no domain code).
 * Counted quantities are taken as base-unit quantities. Retries and versions are not checked, and
 * whoever posts may have counted. Opening copies the sample's stock on the named places.
 */
export class MemoryStockCountApi implements StockCountApi {
  private stored: StockCountReview[];
  private nextId = idOffset;

  constructor(private readonly sample: StockCountSample = stockCountSample) {
    this.stored = structuredClone([...sample.counts]);
  }

  counts(query: StockCountListQuery): Promise<StockCountPage> {
    const rows = this.stored
      .filter((count) => query.state === undefined || count.state === query.state)
      .map(rowOf);
    return Promise.resolve(memoryPage(rows, query.pageToken, query.pageSize));
  }

  sheet(stockCountId: string): Promise<StockCountSheet | null> {
    const count = this.stored.find((candidate) => candidate.stockCountId === stockCountId);
    return Promise.resolve(count ? sheetOf(count) : null);
  }

  review(stockCountId: string): Promise<StockCountReview> {
    return settle(() => this.find(stockCountId));
  }

  open(command: OpenStockCountCommand): Promise<OpenStockCountResult> {
    return settle(() => this.openNow(command));
  }

  private openNow(command: OpenStockCountCommand): OpenStockCountResult {
    const other = this.stored.find(
      (count) =>
        unfinishedStates.includes(count.state) &&
        count.places.some((place) => command.locationIds.includes(place.id)),
    );
    if (other) {
      throw this.refusal(stockCountErrors.scopeOverlap, 'locationIds', other.number);
    }
    const found = this.sample.stock.filter(
      (stock) =>
        command.locationIds.includes(stock.place.id) &&
        (command.itemIds.length === 0 || command.itemIds.includes(stock.item.id)),
    );
    if (found.length === 0) {
      throw this.refusal(stockCountErrors.scopeEmpty, 'locationIds');
    }
    const lines = found.map((stock, position) => ({
      ...stock,
      countLineId: this.newId('line'),
      lineNo: position + 1,
      counted: null,
      variance: null,
      countedBy: null,
      countedAt: null,
    }));
    const places = found
      .map((stock) => stock.place)
      .filter(
        (place, position, all) => all.findIndex((other) => other.id === place.id) === position,
      );
    const count: StockCountReview = {
      ...buildStockCount(
        this.stored.length + 1,
        { state: 'counting', blind: command.blind, places },
        lines,
      ),
      itemCount: command.itemIds.length,
      openedOn: command.businessDate,
    };
    this.stored = [...this.stored, count];
    return {
      commandId: command.commandId,
      stockCountId: count.stockCountId,
      number: count.number,
      lineCount: count.lineCount,
    };
  }

  record(command: RecordCountedQuantitiesCommand): Promise<RecordCountedQuantitiesResult> {
    return settle(() => this.recordNow(command));
  }

  private recordNow(command: RecordCountedQuantitiesCommand): RecordCountedQuantitiesResult {
    const count = this.inState(command.stockCountId, ['counting']);
    const entered = new Map(command.lines.map((line) => [line.countLineId, line.counted]));
    const knownIds = new Set(count.lines.map((line) => line.countLineId));
    if ([...entered.keys()].some((countLineId) => !knownIds.has(countLineId))) {
      throw this.refusal(stockCountErrors.lineNotOnCount, 'lines');
    }
    const lines = count.lines.map((line) => {
      const counted = entered.get(line.countLineId);
      if (counted === undefined) {
        return line;
      }
      return {
        ...line,
        counted,
        variance: {
          value: subtractDecimal(counted.value, line.expected.value),
          unit: line.baseUnit,
        },
        countedBy: count.openedBy,
        countedAt: `${command.businessDate}T09:00:00.000Z`,
      };
    });
    const saved = this.save({ ...count, lines });
    return {
      commandId: command.commandId,
      stockCountId: saved.stockCountId,
      lineCount: command.lines.length,
      version: saved.version,
    };
  }

  finish(command: FinishCountingCommand): Promise<StockCountChangeResult> {
    return settle(() => this.finishNow(command));
  }

  private finishNow(command: FinishCountingCommand): StockCountChangeResult {
    const count = this.inState(command.stockCountId, ['counting']);
    if (count.lines.some((line) => line.counted === null)) {
      throw this.refusal(stockCountErrors.linesUncounted, 'stockCountId');
    }
    return changeResult(this.save({ ...count, state: 'review' }), command.commandId);
  }

  post(command: PostStockCountCommand): Promise<PostStockCountResult> {
    return settle(() => this.postNow(command));
  }

  private postNow(command: PostStockCountCommand): PostStockCountResult {
    const count = this.inState(command.stockCountId, ['review']);
    const batches = Math.ceil(
      varianceLines(count.lines).length / stockCountLimits.adjustmentLinesMax,
    );
    const movementIds = Array.from({ length: batches }, () => this.newId('movement'));
    const saved = this.save({
      ...count,
      state: 'posted',
      postedOn: command.businessDate,
      postedMovementIds: movementIds,
    });
    return { ...changeResult(saved, command.commandId), movementIds };
  }

  cancel(command: CancelStockCountCommand): Promise<StockCountChangeResult> {
    return settle(() => this.cancelNow(command));
  }

  private cancelNow(command: CancelStockCountCommand): StockCountChangeResult {
    const count = this.inState(command.stockCountId, unfinishedStates);
    const saved = this.save({ ...count, state: 'cancelled', cancelReasonCode: command.reasonCode });
    return changeResult(saved, command.commandId);
  }

  private refusal(
    refusal: { code: string; message: string },
    field: string,
    fieldMessage?: string,
  ) {
    return new InventoryCommandFailure({ ...refusal, field, fieldMessage });
  }

  private newId(kind: 'line' | 'movement'): string {
    this.nextId += 1;
    return stockCountSampleId(kind, this.nextId);
  }

  private find(stockCountId: string): StockCountReview {
    const count = this.stored.find((candidate) => candidate.stockCountId === stockCountId);
    if (!count) {
      throw new Error(`The sample has no stock count ${stockCountId}.`);
    }
    return count;
  }

  private inState(stockCountId: string, allowed: readonly CountState[]): StockCountReview {
    const count = this.find(stockCountId);
    if (!allowed.includes(count.state)) {
      throw this.refusal(stockCountErrors.stateNotAllowed, 'stockCountId');
    }
    return count;
  }

  /** Stores the changed count with its totals worked out and its version raised. */
  private save(changed: StockCountReview): StockCountReview {
    const saved = withTotals({ ...changed, version: changed.version + 1 });
    this.stored = this.stored.map((count) =>
      count.stockCountId === saved.stockCountId ? saved : count,
    );
    return saved;
  }
}

/**
 * A list row says when counting finished and how many lines differ only once it has finished. The
 * sample stores no finish time, so the time of the last counted line stands in.
 */
function rowOf(count: StockCountReview): StockCountRow {
  const isFinished = count.state === 'review' || count.state === 'posted';
  const countedAt = count.lines.flatMap((line) => line.countedAt ?? []).sort();
  return stockCountRowSchema.parse({
    ...count,
    finishedAt: isFinished ? (countedAt.at(-1) ?? null) : null,
    varianceLineCount: isFinished ? count.varianceLineCount : null,
  });
}

/** What counters see: a blind count hides the expected quantity, and the parse drops the review's fields. */
function sheetOf(count: StockCountReview): StockCountSheet {
  return stockCountSheetSchema.parse({
    ...count,
    lines: count.lines.map((line) => ({ ...line, expected: count.blind ? null : line.expected })),
  });
}
