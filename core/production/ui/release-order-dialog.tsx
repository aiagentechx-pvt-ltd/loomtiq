import {
  releaseProductionOrderCommandSchema,
  type ProductionOrder,
  type ReleaseProductionOrderCommand,
} from '@loomtiq/contracts';
import { CommandDialog } from './command-dialog';
import type { ProductionApi } from './production-api';

export interface ReleaseOrderDialogProps {
  api: Pick<ProductionApi, 'releaseOrder'>;
  order: ProductionOrder;
  /** The order changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks before a draft gets its number and its materials are requested. */
export function ReleaseOrderDialog({ api, order, onChanged, onClose }: ReleaseOrderDialogProps) {
  return (
    <CommandDialog
      titleKey="production.order.release.title"
      bodyKey="production.order.release.body"
      confirmKey="production.order.release"
      cancelKey="production.order.keep"
      schema={releaseProductionOrderCommandSchema}
      send={(command: ReleaseProductionOrderCommand) => api.releaseOrder(command)}
      body={{ orderId: order.orderId, expectedVersion: order.version }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
