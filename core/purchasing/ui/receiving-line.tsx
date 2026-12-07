import type { ExpectedReceiptDetail, Quantity } from '@loomtiq/contracts';
import {
  Button,
  LookupSelect,
  quantityText,
  StatusChip,
  TextField,
  type ChipTone,
} from '@loomtiq/ui/form';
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
      <LookupSelect
        name={`location-${line.purchaseOrderLineId}`}
        labelKey="purchasing.receiving.location"
        value={line.toLocationId}
        options={locations.map((location) => ({ value: location.id, label: location.code }))}
        onChange={(toLocationId) => onChange({ ...line, toLocationId })}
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
      <p className="lq-qty">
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
    <article className="lq-receiving-line">
      <div className="lq-form-grid">
        <div>
          <strong>{`${line.item.code} ${line.item.name}`}</strong>
          <p className="lq-qty">
            {t('purchasing.receiving.expected')}: {quantityText(line.expectedQuantity)}
          </p>
          <p className="lq-qty">
            {t('purchasing.receiving.open')}: {quantityText(line.openQuantity)}
          </p>
        </div>
        <LineInputs line={line} locations={locations} onChange={onChange} />
        <LineStatus line={line} />
      </div>
      <div className="lq-receiving-line-actions">
        <Button kind="link" onClick={onExpand}>
          {expanded ? t('purchasing.receiving.hideUnits') : t('purchasing.receiving.showUnits')}
        </Button>
        <Button kind="link" onClick={onAddDiscrepancy}>
          {t('purchasing.receiving.addDiscrepancy')}
        </Button>
      </div>
      {expanded ? (
        <ul>
          {line.declaredUnits.map((unit) => (
            <li key={unit.unitId}>{`${unit.label}: ${quantityText(unit.quantity)}`}</li>
          ))}
        </ul>
      ) : null}
      {line.discrepancies.length === 0 ? null : (
        <section aria-label={t('purchasing.receiving.discrepancies')}>
          <ul>
            {line.discrepancies.map((discrepancy, index) => (
              <li key={`${discrepancy.kind}-${index}`}>
                {`${t(`purchasing.receiving.kind.${discrepancy.kind}` as MessageKey)} · ${quantityText(discrepancy.quantity)} · ${t(`purchasing.receiving.disposition.${discrepancy.disposition}` as MessageKey)}`}
                {discrepancy.photoFileIds.length === 0
                  ? null
                  : ` · ${t('purchasing.receiving.photos.count', { count: discrepancy.photoFileIds.length })}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
