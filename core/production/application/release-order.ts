import { permissionKey } from '@loomtiq/auth';
import {
  documentNumberErrors,
  productionOrderErrors,
  releaseProductionOrderCommandSchema,
  releaseProductionOrderResultSchema,
  type ReleaseProductionOrderCommand,
  type ReleaseProductionOrderResult,
} from '@loomtiq/contracts';
import {
  deriveCommandId,
  refuseUniqueViolation,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { judgeMove, type RequestedStock } from '../domain';
import { orderApprove } from '../domain/permissions';
import { ORDER_NUMBER_INDEX, releaseDraftOrder, type OrderRow } from '../infra/order-repository';
import { auditedUpdate } from './audited-row';
import { assertAsRead, holdOrder, statusOf } from './held-order';
import { auditedLines, auditedOutputs } from './order-audit';
import { requireProductionPlace } from './order-content';
import { takeOrderNumber } from './order-number';
import type { ProductionPorts } from './ports';
import { ProductionRefusal, requirePort } from './refusal';
import { releasedContentOf } from './released-content';

const ORDER_FIELD = 'orderId';
/** How inventory names an order on its documents (ADR-0039 D1). */
const ORDER_DOCUMENT_TYPE = 'production_order';

interface ReleaseOrderOptions {
  readonly branchId: string;
  /** Today at the branch. */
  readonly businessDate: string;
  readonly ports: ProductionPorts;
}

type ReleaseSession = CommandSession<ReleaseProductionOrderCommand>;

async function takeDraftToRelease(
  { tx, input }: ReleaseSession,
  { branchId, businessDate, ports }: ReleaseOrderOptions,
): Promise<OrderRow> {
  const { orderId, expectedVersion } = input;
  const order = await holdOrder(tx, { orderId, branchId }, ORDER_FIELD);
  const move = judgeMove(statusOf(order), 'released');
  if (move.kind === 'refused') {
    throw new ProductionRefusal(move.refusal, ORDER_FIELD, move.detail);
  }
  assertAsRead(order, expectedVersion);
  if (order.neededBy < businessDate) {
    throw new ProductionRefusal(productionOrderErrors.neededByPassed, 'neededBy', order.neededBy);
  }
  await requireProductionPlace(tx, ports, { placeId: order.productionPlaceId, branchId });
  return order;
}

/** One request for all the stock the order needs, or null when it needs none. It asks under the caller's own rights. */
async function requestStock(
  { input, executeNested }: ReleaseSession,
  { branchId, businessDate, ports }: ReleaseOrderOptions,
  wanted: { order: OrderRow; number: string; toRequest: readonly RequestedStock[] },
): Promise<string | null> {
  const { order, number, toRequest } = wanted;
  if (toRequest.length === 0) {
    return null;
  }
  const raise = requirePort(ports.raiseMaterialRequest, 'raiseMaterialRequest');
  const { materialRequestId } = await raise({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(input.commandId, 'raise_material_request'),
      businessDate,
      forDocument: { type: ORDER_DOCUMENT_TYPE, id: order.id, code: number },
      neededBy: order.neededBy,
      toLocationId: order.productionPlaceId,
      lines: [...toRequest],
    },
  });
  return materialRequestId;
}

/** Fixes a draft: its own copy of the recipe, a number, and one request for its stock (ADR-0039 D3, D4, D5). */
export function releaseOrderCommand(
  options: ReleaseOrderOptions,
): CommandDefinition<ReleaseProductionOrderCommand, ReleaseProductionOrderResult> {
  const { branchId, ports } = options;
  return {
    module: 'production',
    name: 'release_production_order',
    permission: { kind: 'catalogue', key: permissionKey(orderApprove) },
    schema: releaseProductionOrderCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: releaseProductionOrderResultSchema,
    handle: async (session) => {
      const { tx, input, actor, stamp } = session;
      const order = await takeDraftToRelease(session, options);
      const { lines, outputs, toRequest } = await releasedContentOf(tx, order, ports);
      const companyId = await requirePort(ports.companyOfBranch, 'companyOfBranch')(tx, branchId);
      const number = await takeOrderNumber(tx, companyId);
      const materialRequestId = await requestStock(session, options, { order, number, toRequest });
      const release = { number, materialRequestId, lines, outputs, createdByName: actor.label };
      const written = await refuseUniqueViolation(
        releaseDraftOrder(tx, order, { ...release, stamp }),
        {
          constraint: ORDER_NUMBER_INDEX,
          refuse: () => {
            throw new ProductionRefusal(documentNumberErrors.numberTaken, 'number', number);
          },
        },
      );
      const status = 'released';
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          status,
          version: order.version + 1,
          number,
          materialRequestId,
        },
        auditedRows: [
          auditedUpdate(
            { entity: 'production_order', entityId: order.id, branchId },
            { status: order.status, number: null, material_request_id: null },
            { status, number, material_request_id: materialRequestId },
          ),
          ...auditedOutputs(written.dropped, 'delete'),
          ...auditedOutputs(written.outputs, 'insert'),
          ...auditedLines(written.lines),
        ],
      };
    },
  };
}
