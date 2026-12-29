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
  RecipeRow,
  RecipeVersion,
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
import { memoryPage } from '@loomtiq/ui/form';
import { newestVersionOf } from './newest-version';
import type { ProductionApi, ProductionWriteResult } from './production-api';

function rowOf(recipe: Recipe): RecipeRow {
  const { recipeId, outputItem, outputVariant, versions } = recipe;
  const { recipeVersionId, versionNumber, status } = newestVersionOf(recipe);
  const published = versions.find((version) => version.status === 'published');
  return {
    recipeId,
    outputItem,
    outputVariant,
    newestVersion: { recipeVersionId, versionNumber, status },
    publishedVersion:
      published === undefined
        ? null
        : { recipeVersionId: published.recipeVersionId, versionNumber: published.versionNumber },
  };
}

const accepted = <Result>(result: Result): Promise<ProductionWriteResult<Result>> =>
  Promise.resolve({ ok: true, result });

/** In-memory production API for the stories and the specs. */
export class MemoryProductionApi implements ProductionApi {
  constructor(
    private storedRecipes: readonly Recipe[] = [],
    private storedOrders: readonly ProductionOrder[] = [],
  ) {}

  recipes({ outputItemId, status, pageToken, pageSize }: RecipeListQuery): Promise<RecipePage> {
    const rows = this.storedRecipes
      .filter((recipe) => outputItemId === undefined || recipe.outputItem.id === outputItemId)
      .filter(
        ({ versions }) =>
          status === undefined || versions.some((version) => version.status === status),
      )
      .map(rowOf);
    return Promise.resolve(memoryPage(rows, pageToken, pageSize));
  }

  recipe(recipeId: string): Promise<Recipe | null> {
    return Promise.resolve(
      this.storedRecipes.find((recipe) => recipe.recipeId === recipeId) ?? null,
    );
  }

  /** Answers as if the version was saved. The recipes it shows stay as they are. */
  saveRecipeVersion({
    commandId,
    recipe,
  }: SaveRecipeVersionCommand): Promise<ProductionWriteResult<SaveRecipeVersionResult>> {
    const isNew = recipe.kind === 'new';
    const result = {
      commandId,
      recipeId: isNew ? crypto.randomUUID() : recipe.recipeId,
      recipeVersionId: crypto.randomUUID(),
      versionNumber: 1,
      version: 1,
    };
    return Promise.resolve({ ok: true, result });
  }

  publishRecipeVersion(command: PublishRecipeVersionCommand) {
    return this.changeStatus(command, 'published');
  }

  retireRecipeVersion(command: RetireRecipeVersionCommand) {
    return this.changeStatus(command, 'retired');
  }

  orders({ status, pageToken, pageSize }: ProductionOrderListQuery): Promise<ProductionOrderPage> {
    const rows = this.storedOrders.filter(
      (order) => status === undefined || order.status === status,
    );
    return Promise.resolve(memoryPage(rows, pageToken, pageSize));
  }

  order(orderId: string): Promise<ProductionOrder | null> {
    return Promise.resolve(this.storedOrders.find((order) => order.orderId === orderId) ?? null);
  }

  /** Answers as if the draft was saved. The orders it shows stay as they are. */
  saveOrder({
    commandId,
    draft,
  }: SaveProductionOrderCommand): Promise<ProductionWriteResult<SaveProductionOrderResult>> {
    const orderId = draft?.orderId ?? crypto.randomUUID();
    const version = (draft?.expectedVersion ?? 0) + 1;
    return Promise.resolve({ ok: true, result: { commandId, orderId, version } });
  }

  releaseOrder(
    command: ReleaseProductionOrderCommand,
  ): Promise<ProductionWriteResult<ReleaseProductionOrderResult>> {
    const number = 'PRO-0099';
    const result = this.moveOrder(command, { status: 'released', number });
    return accepted({ ...result, number, materialRequestId: crypto.randomUUID() });
  }

  completeOrder(command: CompleteProductionOrderCommand) {
    return accepted(this.moveOrder(command, { status: 'completed' }));
  }

  closeOrder(command: CloseProductionOrderCommand) {
    return accepted(this.moveOrder(command, { status: 'closed' }));
  }

  cancelOrder(command: CancelProductionOrderCommand) {
    return accepted(this.moveOrder(command, { status: 'cancelled' }));
  }

  /** Answers as if the limit was accepted. The order it shows stays as it is. */
  acceptDeviation({
    commandId,
    orderLineId,
  }: AcceptDeviationCommand): Promise<ProductionWriteResult<OrderLineResult>> {
    return accepted({ commandId, orderId: crypto.randomUUID(), orderLineId });
  }

  /** Answers as if the line was finished. The order it shows stays as it is. */
  finishLine({
    commandId,
    orderLineId,
  }: FinishLineCommand): Promise<ProductionWriteResult<OrderLineResult>> {
    return accepted({ commandId, orderId: crypto.randomUUID(), orderLineId });
  }

  /** Answers as if the movement was reversed. The order it shows stays as it is. */
  reversePosting({
    commandId,
    orderId,
  }: ReverseOrderPostingCommand): Promise<ProductionWriteResult<ReverseOrderPostingResult>> {
    const movementIds = [crypto.randomUUID()];
    return accepted({ commandId, orderId, status: 'in_progress', movementIds });
  }

  private moveOrder(
    { commandId, orderId, expectedVersion }: CompleteProductionOrderCommand,
    change: Pick<ProductionOrder, 'status'> & Partial<Pick<ProductionOrder, 'number'>>,
  ): ProductionOrderStatusResult {
    const version = expectedVersion + 1;
    this.storedOrders = this.storedOrders.map((order) =>
      order.orderId === orderId ? { ...order, ...change, version } : order,
    );
    return { commandId, orderId, status: change.status, version };
  }

  private changeStatus(
    { commandId, recipeVersionId, expectedVersion }: PublishRecipeVersionCommand,
    status: RecipeVersion['status'],
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>> {
    const version = expectedVersion + 1;
    this.storedRecipes = this.storedRecipes.map((recipe) => ({
      ...recipe,
      versions: recipe.versions.map((stored) =>
        stored.recipeVersionId === recipeVersionId ? { ...stored, status, version } : stored,
      ),
    }));
    return Promise.resolve({ ok: true, result: { commandId, recipeVersionId, status, version } });
  }
}
