import type {
  AcceptDeviationCommand,
  CancelProductionOrderCommand,
  CloseProductionOrderCommand,
  CompleteProductionOrderCommand,
  FinishLineCommand,
  OrderLineResult,
  ProductionOrder,
  ProductionOrderListQuery,
  ProductionOrderPage,
  ProductionOrderStatusResult,
  PublishRecipeVersionCommand,
  Recipe,
  RecipeListQuery,
  RecipePage,
  RecipeVersionStatusResult,
  ReleaseProductionOrderCommand,
  ReleaseProductionOrderResult,
  RetireRecipeVersionCommand,
  ReverseOrderPostingCommand,
  ReverseOrderPostingResult,
  SaveProductionOrderCommand,
  SaveProductionOrderResult,
  SaveRecipeVersionCommand,
  SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** A command that was judged: done, or refused with the reason. */
export type ProductionWriteResult<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

/** The production screens talk to this port. The HTTP client and the sample store both fit. */
export interface ProductionApi {
  recipes(query: RecipeListQuery): Promise<RecipePage>;
  /** Null when there is no recipe with this id. */
  recipe(recipeId: string): Promise<Recipe | null>;
  saveRecipeVersion(
    command: SaveRecipeVersionCommand,
  ): Promise<ProductionWriteResult<SaveRecipeVersionResult>>;
  publishRecipeVersion(
    command: PublishRecipeVersionCommand,
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>>;
  retireRecipeVersion(
    command: RetireRecipeVersionCommand,
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>>;
  orders(query: ProductionOrderListQuery): Promise<ProductionOrderPage>;
  /** Null when there is no order with this id in the branch. */
  order(orderId: string): Promise<ProductionOrder | null>;
  saveOrder(
    command: SaveProductionOrderCommand,
  ): Promise<ProductionWriteResult<SaveProductionOrderResult>>;
  releaseOrder(
    command: ReleaseProductionOrderCommand,
  ): Promise<ProductionWriteResult<ReleaseProductionOrderResult>>;
  completeOrder(
    command: CompleteProductionOrderCommand,
  ): Promise<ProductionWriteResult<ProductionOrderStatusResult>>;
  closeOrder(
    command: CloseProductionOrderCommand,
  ): Promise<ProductionWriteResult<ProductionOrderStatusResult>>;
  cancelOrder(
    command: CancelProductionOrderCommand,
  ): Promise<ProductionWriteResult<ProductionOrderStatusResult>>;
  acceptDeviation(command: AcceptDeviationCommand): Promise<ProductionWriteResult<OrderLineResult>>;
  finishLine(command: FinishLineCommand): Promise<ProductionWriteResult<OrderLineResult>>;
  reversePosting(
    command: ReverseOrderPostingCommand,
  ): Promise<ProductionWriteResult<ReverseOrderPostingResult>>;
}
