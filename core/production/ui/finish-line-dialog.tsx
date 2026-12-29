import {
  finishLineCommandSchema,
  type FinishLineCommand,
  type ProductionOrder,
  type ProductionOrderLine,
} from '@loomtiq/contracts';
import { quantityText } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import { CommandDialog } from './command-dialog';
import { takesOwnOutput } from './line-state';
import type { ProductionApi } from './production-api';

export interface FinishLineDialogProps {
  api: Pick<ProductionApi, 'finishLine'>;
  order: ProductionOrder;
  line: ProductionOrderLine;
  /** The line changed, here or by someone else, so the order is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Only a line with limits is judged. One without, or one that packing uses, is just marked as finished. */
function bodyKeyOf(line: ProductionOrderLine, order: ProductionOrder): MessageKey {
  if (takesOwnOutput(line, order)) {
    return 'production.order.finishLine.body.packing';
  }
  return line.lowerLimit === null
    ? 'production.order.finishLine.body.noLimits'
    : 'production.order.finishLine.body';
}

/** Asks before a line is finished, because only the reversal of a dispensing opens it again. */
export function FinishLineDialog({ api, order, line, onChanged, onClose }: FinishLineDialogProps) {
  return (
    <CommandDialog
      titleKey="production.order.finishLine.title"
      titleVars={{ line: line.lineNo }}
      bodyKey={bodyKeyOf(line, order)}
      bodyVars={{
        dispensed: quantityText(line.dispensed),
        lower: quantityText(line.lowerLimit),
        upper: quantityText(line.upperLimit),
      }}
      confirmKey="production.dispense.finishLine"
      cancelKey="form.cancel"
      schema={finishLineCommandSchema}
      send={(command: FinishLineCommand) => api.finishLine(command)}
      body={{ orderLineId: line.lineId }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
