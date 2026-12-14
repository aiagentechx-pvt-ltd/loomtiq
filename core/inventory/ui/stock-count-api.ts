import type {
  CancelStockCountCommand,
  FinishCountingCommand,
  OpenStockCountCommand,
  OpenStockCountResult,
  PostStockCountCommand,
  PostStockCountResult,
  RecordCountedQuantitiesCommand,
  RecordCountedQuantitiesResult,
  StockCountChangeResult,
  StockCountListQuery,
  StockCountPage,
  StockCountReview,
  StockCountSheet,
} from '@loomtiq/contracts';

/** The count screens talk to this port. The HTTP client and the sample store both fit. */
export interface StockCountApi {
  counts(query: StockCountListQuery): Promise<StockCountPage>;
  /** What counters see. Resolves to null when no count has this id. */
  sheet(stockCountId: string): Promise<StockCountSheet | null>;
  /** What the reviewer sees, with the expected quantity and the variance of every line. */
  review(stockCountId: string): Promise<StockCountReview>;
  open(command: OpenStockCountCommand): Promise<OpenStockCountResult>;
  record(command: RecordCountedQuantitiesCommand): Promise<RecordCountedQuantitiesResult>;
  finish(command: FinishCountingCommand): Promise<StockCountChangeResult>;
  post(command: PostStockCountCommand): Promise<PostStockCountResult>;
  cancel(command: CancelStockCountCommand): Promise<StockCountChangeResult>;
}
