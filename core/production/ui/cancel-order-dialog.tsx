import { useState } from 'react';
import {
  cancelProductionOrderCommandSchema,
  productionOrderCancelReasons,
  type CancelProductionOrderCommand,
  type ProductionOrder,
} from '@loomtiq/contracts';
import { CommandDialog } from './command-dialog';
import type { ProductionApi } from './production-api';
import { ReasonField } from './reason-field';

export interface CancelOrderDialogProps {
  api: Pick<ProductionApi, 'cancelOrder'>;
  order: ProductionOrder;
  /** The order changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks for a reason, then cancels an order on which nothing was posted yet. */
export function CancelOrderDialog({ api, order, onChanged, onClose }: CancelOrderDialogProps) {
  const [reasonCode, setReasonCode] = useState<CancelProductionOrderCommand['reasonCode'] | null>(
    null,
  );
  const isDraft = order.status === 'draft';
  return (
    <CommandDialog
      titleKey={isDraft ? 'production.order.cancel.title.draft' : 'production.order.cancel.title'}
      titleVars={{ number: order.number ?? '' }}
      bodyKey={isDraft ? 'production.order.cancel.body.draft' : 'production.order.cancel.body'}
      confirmKey="production.order.cancel"
      cancelKey="production.order.keep"
      isDanger
      schema={cancelProductionOrderCommandSchema}
      send={(command: CancelProductionOrderCommand) => api.cancelOrder(command)}
      body={{ orderId: order.orderId, expectedVersion: order.version, reasonCode }}
      fields={{
        inputs: (
          <ReasonField
            reasons={productionOrderCancelReasons}
            wordsOf={(reason) => `production.order.cancel.reason.${reason}`}
            chosen={reasonCode}
            onChange={setReasonCode}
          />
        ),
        isFilled: reasonCode !== null,
        invalidKey: 'production.order.reason.required',
      }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
