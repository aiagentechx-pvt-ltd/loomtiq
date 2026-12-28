import {
  closeProductionOrderCommandSchema,
  completeProductionOrderCommandSchema,
  releaseProductionOrderCommandSchema,
  type CompleteProductionOrderCommand,
  type ProductionOrder,
  type ProductionOrderStatusResult,
} from '@loomtiq/contracts';
import { CommandDialog } from './command-dialog';
import type { ProductionApi, ProductionWriteResult } from './production-api';

/** The steps that ask for nothing but a yes. A cancel asks for a reason too. */
export type OrderStep = 'release' | 'complete' | 'close';

/** The three take the same command: the order and the version that was read. */
type OrderStepCommand = CompleteProductionOrderCommand;

export type OrderStepApi = Pick<ProductionApi, 'releaseOrder' | 'completeOrder' | 'closeOrder'>;

export interface OrderStepDialogProps {
  api: OrderStepApi;
  step: OrderStep;
  order: ProductionOrder;
  /** The order changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
}

const schemas = {
  release: releaseProductionOrderCommandSchema,
  complete: completeProductionOrderCommandSchema,
  close: closeProductionOrderCommandSchema,
};

type SendStep = (
  api: OrderStepApi,
  command: OrderStepCommand,
) => Promise<ProductionWriteResult<ProductionOrderStatusResult>>;

const senders: Record<OrderStep, SendStep> = {
  release: (api, command) => api.releaseOrder(command),
  complete: (api, command) => api.completeOrder(command),
  close: (api, command) => api.closeOrder(command),
};

/** Asks before an order moves to its next status. */
export function OrderStepDialog({ api, step, order, onChanged, onClose }: OrderStepDialogProps) {
  return (
    <CommandDialog
      titleKey={`production.order.${step}.title`}
      titleVars={{ number: order.number ?? '' }}
      bodyKey={`production.order.${step}.body`}
      confirmKey={`production.order.${step}`}
      cancelKey="production.order.keep"
      schema={schemas[step]}
      send={(command: OrderStepCommand) => senders[step](api, command)}
      body={{ orderId: order.orderId, expectedVersion: order.version }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
