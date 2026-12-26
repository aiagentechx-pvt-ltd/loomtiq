import { useState } from 'react';
import {
  acceptDeviationCommandSchema,
  type AcceptDeviationCommand,
  type ProductionOrderLine,
} from '@loomtiq/contracts';
import { ChoiceField, quantityText, Stack, TextField, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CommandDialog } from './command-dialog';
import type { ProductionApi } from './production-api';

export interface AcceptDeviationDialogProps {
  api: Pick<ProductionApi, 'acceptDeviation'>;
  line: ProductionOrderLine;
  /** The line changed, here or by someone else, so the order is read again. */
  onChanged: () => void;
  onClose: () => void;
}

interface DeviationDraft {
  side: AcceptDeviationCommand['limit']['side'];
  /** As typed, in the base unit of the item. */
  limit: string;
  reason: string;
}

interface DeviationInputsProps {
  line: ProductionOrderLine;
  draft: DeviationDraft;
  onChange: (change: Partial<DeviationDraft>) => void;
}

function DeviationInputs({ line, draft, onChange }: DeviationInputsProps) {
  const t = useMessages();
  const { side, limit, reason } = draft;
  return (
    <Stack>
      <p className="lq-field-hint">
        {t('production.order.deviation.now', {
          lower: quantityText(line.lowerLimit),
          upper: quantityText(line.upperLimit),
          dispensed: quantityText(line.dispensed),
        })}
      </p>
      <ChoiceField
        labelKey="production.order.deviation.side"
        name="side"
        value={side}
        options={[
          { value: 'lower', label: t('production.order.column.lower') },
          { value: 'upper', label: t('production.order.column.upper') },
        ]}
        onChange={(value) => {
          onChange({ side: value === 'lower' ? 'lower' : 'upper' });
        }}
      />
      <TextField
        labelKey={`production.order.deviation.${side}`}
        name="limit"
        required
        inputMode="decimal"
        suffix={unitSymbol(line.dispensed.unit)}
        value={limit}
        onChange={(value) => {
          onChange({ limit: value });
        }}
      />
      <TextField
        labelKey="production.order.reason"
        name="reason"
        required
        value={reason}
        onChange={(value) => {
          onChange({ reason: value });
        }}
      />
    </Stack>
  );
}

/** Asks for a new limit and a reason, then accepts it for one order line. */
export function AcceptDeviationDialog(props: AcceptDeviationDialogProps) {
  const { api, line, onChanged, onClose } = props;
  const [draft, setDraft] = useState<DeviationDraft>({ side: 'upper', limit: '', reason: '' });
  const limitValue = draft.limit.trim();
  const reason = draft.reason.trim();
  return (
    <CommandDialog
      titleKey="production.order.deviation.title"
      titleVars={{ line: line.lineNo }}
      bodyKey="production.order.deviation.body"
      confirmKey="production.order.deviation"
      cancelKey="form.cancel"
      schema={acceptDeviationCommandSchema}
      send={(command: AcceptDeviationCommand) => api.acceptDeviation(command)}
      body={{
        orderLineId: line.lineId,
        limit: { side: draft.side, quantity: { value: limitValue, unit: line.dispensed.unit } },
        reason,
      }}
      fields={{
        inputs: (
          <DeviationInputs
            line={line}
            draft={draft}
            onChange={(change) => {
              setDraft((before) => ({ ...before, ...change }));
            }}
          />
        ),
        isFilled: limitValue !== '' && reason !== '',
        invalidKey: 'production.order.deviation.invalid',
      }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
