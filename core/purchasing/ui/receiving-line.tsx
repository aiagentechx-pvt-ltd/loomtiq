import type { ExpectedReceiptDetail, Quantity } from '@loomtiq/contracts';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { DiscrepancyDraft } from './discrepancy-form';
import { quantityDifference } from './receiving-tolerance';

export interface ReceivingLineState {
  purchaseOrderLineId: string;
  lineId: string | null;
  item: { code: string; name: string };
  expectedQuantity: Quantity;
  openQuantity: Quantity;
  countedValue: string;
  lotCode: string;
  toLocationId: string;
  declaredUnits: ExpectedReceiptDetail['lines'][number]['units'];
  discrepancies: DiscrepancyDraft[];
  toleranceResult: 'within' | 'over' | 'under';
  needsApproval: boolean;
}

const tones = {
  within: 'success',
  over: 'warning',
  under: 'info',
} as const satisfies Record<ReceivingLineState['toleranceResult'], ChipTone>;

export interface ReceivingLineProps {
  line: ReceivingLineState;
  locations: readonly { id: string; code: string }[];
  expanded: boolean;
  onExpand: () => void;
  onChange: (next: ReceivingLineState) => void;
  onAddDiscrepancy: () => void;
}

function LineInputs({
  line,
  locations,
  onChange,
}: {
  line: ReceivingLineState;
  locations: readonly { id: string; code: string }[];
  onChange: (next: ReceivingLineState) => void;
}) {
  return (
    <>
      <TextField
        name={`counted-${line.purchaseOrderLineId}`}
        labelKey="purchasing.receiving.counted"
        value={line.countedValue}
        onChange={(countedValue) => onChange({ ...line, countedValue })}
        required
      />
      <TextField
        name={`lot-${line.purchaseOrderLineId}`}
        labelKey="purchasing.receiving.lot"
        value={line.lotCode}
        onChange={(lotCode) => onChange({ ...line, lotCode })}
        optional
      />
    </>
  );
}

function LineStatus({ line }: { line: ReceivingLineState }) {
  const t = useMessages();
  const difference = quantityDifference(line.expectedQuantity, line.countedValue);
  return (
    <div>
        {t('purchasing.receiving.difference')}: {quantityText(difference)}
      </p>
      <StatusChip tone={tones[line.toleranceResult]} dot>
        {t(`purchasing.receiving.tolerance.${line.toleranceResult}` as MessageKey)}
      </StatusChip>
      {line.needsApproval ? (
        <StatusChip tone="warning">{t('purchasing.receiving.needsApproval')}</StatusChip>
      ) : null}
    </div>
  );
}

/** One expected-receipt line: counts, lot, location, tolerance and discrepancies. */
export function ReceivingLine({
  line,
  locations,
  expanded,
  onExpand,
  onChange,
  onAddDiscrepancy,
}: ReceivingLineProps) {
  const t = useMessages();
  return (
        <div>
          <strong>{`${line.item.code} ${line.item.name}`}</strong>
            {t('purchasing.receiving.expected')}: {quantityText(line.expectedQuantity)}
          </p>
            {t('purchasing.receiving.open')}: {quantityText(line.openQuantity)}
          </p>
        </div>
        <LineInputs line={line} locations={locations} onChange={onChange} />
        <LineStatus line={line} />
          {expanded ? t('purchasing.receiving.hideUnits') : t('purchasing.receiving.showUnits')}
        </Button>
      {expanded ? (
        <ul>
          {line.declaredUnits.map((unit) => (
            <li key={unit.unitId}>{`${unit.label}: ${quantityText(unit.quantity)}`}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
