import { useState } from 'react';
import {
  orderReversalReasons,
  reverseOrderPostingCommandSchema,
  type ProductionOrderPosting,
  type ReverseOrderPostingCommand,
} from '@loomtiq/contracts';
import { branchPlainDate } from '@loomtiq/ui/form';
import { useBranchClock } from '@loomtiq/ui/shell';
import { CommandDialog } from './command-dialog';
import type { ProductionApi } from './production-api';
import { ReasonField } from './reason-field';

export interface ReversePostingDialogProps {
  api: Pick<ProductionApi, 'reversePosting'>;
  orderId: string;
  posting: ProductionOrderPosting;
  /** The order changed, here or by someone else, so it is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks for a reason, then undoes one stock movement of an order with a second one. */
export function ReversePostingDialog(props: ReversePostingDialogProps) {
  const { api, orderId, posting, onChanged, onClose } = props;
  const { timeZone } = useBranchClock();
  // Fixed when the dialog opens: past midnight a second press would else be a new command.
  const [businessDate] = useState(() => branchPlainDate(new Date(), timeZone));
  const [reasonCode, setReasonCode] = useState<ReverseOrderPostingCommand['reasonCode'] | null>(
    null,
  );
  return (
    <CommandDialog
      titleKey="production.order.reverse.title"
      bodyKey="production.order.reverse.body"
      confirmKey="production.order.reverse"
      cancelKey="form.cancel"
      isDanger
      schema={reverseOrderPostingCommandSchema}
      send={(command: ReverseOrderPostingCommand) => api.reversePosting(command)}
      body={{ orderId, movementId: posting.movementId, businessDate, reasonCode }}
      fields={{
        inputs: (
          <ReasonField
            reasons={orderReversalReasons}
            wordsOf={(reason) => `production.order.reverse.reason.${reason}`}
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
