import type { ProductionOrder } from '@loomtiq/contracts';
import { StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type ProductionOrderStatus = ProductionOrder['status'];

const tones: Record<ProductionOrderStatus, ChipTone> = {
  draft: 'neutral',
  released: 'info',
  in_progress: 'warning',
  completed: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
};

/** The status of an order as a word; the colour only repeats it. */
export function OrderStatusChip({ status }: { status: ProductionOrderStatus }) {
  const t = useMessages();
  return (
    <StatusChip tone={tones[status]} dot>
      {t(`production.order.status.${status}`)}
    </StatusChip>
  );
}
