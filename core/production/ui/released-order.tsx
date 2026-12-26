import { useState } from 'react';
import type {
  ProductionOrder,
  ProductionOrderLine,
  ProductionOrderPosting,
} from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { AcceptDeviationDialog } from './accept-deviation-dialog';
import { mayAcceptDeviation, mayReverse } from './order-steps';
import { PostingTable } from './posting-table';
import type { ProductionApi } from './production-api';
import { ReversePostingDialog } from './reverse-posting-dialog';
import { VarianceTable } from './variance-table';
import { OutputTable, PackingUseTable } from './yield-tables';

export interface ReleasedOrderProps {
  api: Pick<ProductionApi, 'acceptDeviation' | 'reversePosting'>;
  grants: readonly ActionGrant[];
  order: ProductionOrder;
  onChanged: () => void;
}

/** What was dispensed, reported and moved since the release, and the corrections a person may make. */
export function ReleasedOrder({ api, grants, order, onChanged }: ReleasedOrderProps) {
  const [line, setLine] = useState<ProductionOrderLine | null>(null);
  const [posting, setPosting] = useState<ProductionOrderPosting | null>(null);
  return (
    <>
      <VarianceTable
        order={order}
        onAcceptDeviation={mayAcceptDeviation(order, grants) ? setLine : undefined}
      />
      <OutputTable outputs={order.outputs} />
      {order.packingUse.length === 0 ? null : <PackingUseTable uses={order.packingUse} />}
      {order.postings.length === 0 ? null : (
        <PostingTable
          postings={order.postings}
          onReverse={mayReverse(order, grants) ? setPosting : undefined}
        />
      )}
      {line === null ? null : (
        <AcceptDeviationDialog
          api={api}
          line={line}
          onChanged={onChanged}
          onClose={() => {
            setLine(null);
          }}
        />
      )}
      {posting === null ? null : (
        <ReversePostingDialog
          api={api}
          orderId={order.orderId}
          posting={posting}
          onChanged={onChanged}
          onClose={() => {
            setPosting(null);
          }}
        />
      )}
    </>
  );
}
