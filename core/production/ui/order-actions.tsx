import { useState } from 'react';
import type { ProductionOrder } from '@loomtiq/contracts';
import { Button, type ActionGrant } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CancelOrderDialog } from './cancel-order-dialog';
import { OrderStepDialog, type OrderStepApi } from './order-step-dialog';
import { mayCancel, nextStepOf } from './order-steps';
import type { ProductionApi } from './production-api';

export interface OrderActionsProps {
  api: OrderStepApi & Pick<ProductionApi, 'cancelOrder'>;
  grants: readonly ActionGrant[];
  order: ProductionOrder;
  /** Absent when the order cannot be edited here. */
  onEdit?: () => void;
  /** Reads the order again. That takes this part off the page, and an open dialog with it. */
  onChanged: () => void;
}

/** What the person may do with the order as a whole, by its status and their permissions. */
export function OrderActions({ api, grants, order, onEdit, onChanged }: OrderActionsProps) {
  const t = useMessages();
  const [asked, setAsked] = useState<'step' | 'cancel' | null>(null);
  const step = nextStepOf(order, grants);
  const canCancel = mayCancel(order, grants);
  if (step === null && !canCancel && onEdit === undefined) {
    return null;
  }
  const dialogProps = {
    api,
    order,
    onChanged,
    onClose: () => {
      setAsked(null);
    },
  };
  return (
    <div className="lq-page-actions">
      {canCancel ? (
        <Button
          onClick={() => {
            setAsked('cancel');
          }}
        >
          {t('production.order.cancel')}
        </Button>
      ) : null}
      {onEdit === undefined ? null : <Button onClick={onEdit}>{t('production.order.edit')}</Button>}
      {step === null ? null : (
        <Button
          primary
          onClick={() => {
            setAsked('step');
          }}
        >
          {t(`production.order.${step}`)}
        </Button>
      )}
      {asked === 'cancel' ? <CancelOrderDialog {...dialogProps} /> : null}
      {asked === 'step' && step !== null ? <OrderStepDialog {...dialogProps} step={step} /> : null}
    </div>
  );
}
