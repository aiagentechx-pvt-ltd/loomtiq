import { useState } from 'react';
import type {
  ProductionOrder,
  ProductionOrderLine,
  ProductionOrderPosting,
} from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { AcceptDeviationDialog } from './accept-deviation-dialog';
import { FinishLineDialog } from './finish-line-dialog';
import { mayAcceptDeviation, mayFinishLine, mayReverse } from './order-steps';
import { PostingTable } from './posting-table';
import type { ProductionApi } from './production-api';
import { ReversePostingDialog } from './reverse-posting-dialog';
import { VarianceTable } from './variance-table';
import { OutputTable, PackingUseTable } from './yield-tables';

export interface ReleasedOrderProps {
  api: Pick<ProductionApi, 'acceptDeviation' | 'finishLine' | 'reversePosting'>;
  grants: readonly ActionGrant[];
  order: ProductionOrder;
  /** Reads the order again. That takes this part off the page, and an open dialog with it. */
  onChanged: () => void;
}

/** What was dispensed, reported and moved since the release, and the corrections a person may make. */
export function ReleasedOrder({ api, grants, order, onChanged }: ReleasedOrderProps) {
  const [lineToAccept, setLineToAccept] = useState<ProductionOrderLine | null>(null);
  const [lineToFinish, setLineToFinish] = useState<ProductionOrderLine | null>(null);
  const [postingToReverse, setPostingToReverse] = useState<ProductionOrderPosting | null>(null);
  return (
    <>
      <VarianceTable
        order={order}
        onAcceptDeviation={mayAcceptDeviation(order, grants) ? setLineToAccept : undefined}
        onFinish={mayFinishLine(order, grants) ? setLineToFinish : undefined}
      />
      <OutputTable outputs={order.outputs} />
      {order.packingUse.length === 0 ? null : <PackingUseTable uses={order.packingUse} />}
      {order.postings.length === 0 ? null : (
        <PostingTable
          postings={order.postings}
          onReverse={mayReverse(order, grants) ? setPostingToReverse : undefined}
        />
      )}
      {lineToAccept === null ? null : (
        <AcceptDeviationDialog
          api={api}
          line={lineToAccept}
          onChanged={onChanged}
          onClose={() => {
            setLineToAccept(null);
          }}
        />
      )}
      {lineToFinish === null ? null : (
        <FinishLineDialog
          api={api}
          order={order}
          line={lineToFinish}
          onChanged={onChanged}
          onClose={() => {
            setLineToFinish(null);
          }}
        />
      )}
      {postingToReverse === null ? null : (
        <ReversePostingDialog
          api={api}
          orderId={order.orderId}
          posting={postingToReverse}
          onChanged={onChanged}
          onClose={() => {
            setPostingToReverse(null);
          }}
        />
      )}
    </>
  );
}
