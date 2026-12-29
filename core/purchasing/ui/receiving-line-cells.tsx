import {
  Button,
  Input,
  quantityText,
  Select,
  StackedMeter,
  StatusChip,
  textOrDash,
  type ChipTone,
} from '@loomtiq/ui/form';
import { keepOpenDisposition } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { progressPercent, withLotCode } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { quantityDifference } from './receiving-tolerance';

export interface LineCellProps {
  line: ReceivingLineState;
  onChange: (next: ReceivingLineState) => void;
}

const toleranceTones = {
  within: 'success',
  over: 'warning',
  under: 'info',
} as const satisfies Record<ReceivingLineState['toleranceResult'], ChipTone>;

const toleranceWords = {
  within: 'purchasing.receiving.tolerance.within',
  over: 'purchasing.receiving.tolerance.over',
  under: 'purchasing.receiving.tolerance.under',
} as const satisfies Record<ReceivingLineState['toleranceResult'], MessageKey>;

const kindWords = {
  short: 'purchasing.receiving.kind.short',
  excess: 'purchasing.receiving.kind.excess',
  damaged: 'purchasing.receiving.kind.damaged',
  wrong_item: 'purchasing.receiving.kind.wrong_item',
} as const satisfies Record<ReceivingLineState['discrepancies'][number]['kind'], MessageKey>;

const dispositionWords = new Map<string, MessageKey>([
  ['accept', 'purchasing.receiving.disposition.accept'],
  ['return', 'purchasing.receiving.disposition.return'],
  ['claim', 'purchasing.receiving.disposition.claim'],
  ['inspect', 'purchasing.receiving.disposition.inspect'],
  [keepOpenDisposition, 'purchasing.receiving.disposition.keep_open'],
]);

/** The word of a decision, or its key when a newer server sends one this screen has no word for. */
function dispositionText(disposition: string, t: Translate): string {
  const word = dispositionWords.get(disposition);
  return word === undefined ? disposition : t(word);
}

export function PoLineCell({ line }: { line: ReceivingLineState }) {
  const t = useMessages();
  return (
    <>
      <strong>{line.lineNumber ?? textOrDash(null)}</strong>
      <div className="lq-qty">{textOrDash(line.purchaseOrderNumber)}</div>
      {line.lotPosition === null ? null : (
        <div>{t('purchasing.receiving.lotPosition', { position: line.lotPosition })}</div>
      )}
    </>
  );
}

export function ItemCell({ line }: { line: ReceivingLineState }) {
  return (
    <>
      <strong>{line.item.code}</strong>
      <div>{line.item.name}</div>
    </>
  );
}

type Translate = ReturnType<typeof useMessages>;

/**
 * Names a line for its inputs: one receipt may hold several lines of one item, so the purchase
 * order line number tells them apart. An order line counted in several lots has a row for each, so
 * the lot's place is added.
 */
export function rowName(
  line: { lineNumber: number | null; lotPosition: number | null; item: { code: string } },
  t: Translate,
): string {
  const { lineNumber, lotPosition, item } = line;
  const orderLine =
    lineNumber === null
      ? item.code
      : t('purchasing.receiving.rowName', { line: lineNumber, code: item.code });
  if (lotPosition === null) return orderLine;
  return t('purchasing.receiving.lotRowName', { row: orderLine, position: lotPosition });
}

/** The counted quantity with its unit, or a dash while the count is empty or not a number. */
function countedText(line: ReceivingLineState): string {
  const counted = line.countedValue.trim();
  if (counted === '') return textOrDash(null);
  try {
    parseDecimal(counted);
  } catch {
    return textOrDash(null);
  }
  return quantityText({ value: counted, unit: line.expectedQuantity.unit });
}

export function LotCell({ line, onChange }: LineCellProps) {
  const t = useMessages();
  return (
    <Input
      aria-label={t('purchasing.receiving.lotFor', { row: rowName(line, t) })}
      value={line.lotCode}
      onChange={(lotCode) => onChange(withLotCode(line, lotCode))}
    />
  );
}

export function ExpectedCell({ line }: { line: ReceivingLineState }) {
  const t = useMessages();
  return (
    <>
      {quantityText(line.expectedQuantity)}
      <div>
        {t('purchasing.receiving.open')}: {quantityText(line.openQuantity)}
      </div>
    </>
  );
}

export function CountedCell({ line, onChange }: LineCellProps) {
  const t = useMessages();
  return (
    <Input
      aria-label={t('purchasing.receiving.countedFor', { row: rowName(line, t) })}
      value={line.countedValue}
      onChange={(countedValue) => onChange({ ...line, countedValue })}
    />
  );
}

export function LocationCell({
  line,
  locations,
  onChange,
}: LineCellProps & { locations: readonly { id: string; code: string }[] }) {
  const t = useMessages();
  return (
    <Select
      aria-label={t('purchasing.receiving.locationFor', { row: rowName(line, t) })}
      value={line.toLocationId}
      options={locations.map((location) => ({ value: location.id, label: location.code }))}
      onChange={(toLocationId) => onChange({ ...line, toLocationId })}
    />
  );
}

/** The difference of the order line: every lot of it shows the same one. */
export function DifferenceCell(props: { line: ReceivingLineState; orderLineCounted: string }) {
  const t = useMessages();
  const { line } = props;
  const difference = quantityDifference(line.expectedQuantity, props.orderLineCounted);
  return (
    <>
      <div>{quantityText(difference)}</div>
      <StatusChip tone={toleranceTones[line.toleranceResult]} dot>
        {t(toleranceWords[line.toleranceResult])}
      </StatusChip>
      {line.needsApproval ? (
        <StatusChip tone="warning">{t('purchasing.receiving.needsApproval')}</StatusChip>
      ) : null}
    </>
  );
}

export function ProgressCell({ line }: { line: ReceivingLineState }) {
  const t = useMessages();
  const label = t('purchasing.receiving.progress', {
    row: rowName(line, t),
    counted: countedText(line),
    expected: quantityText(line.expectedQuantity),
  });
  return (
    <StackedMeter
      size="cell-narrow"
      segments={[
        {
          tone: 'teal',
          label,
          percent: progressPercent(line.expectedQuantity.value, line.countedValue),
        },
      ]}
    />
  );
}

/** Under the line and not in a column: the table has no room for one beside the fields. */
export function LineActions(props: {
  line: ReceivingLineState;
  expanded: boolean;
  onExpand: () => void;
  onAddDiscrepancy: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-row-actions" role="group" aria-label={rowName(props.line, t)}>
      <Button kind="link" size="small" onClick={props.onExpand}>
        {props.expanded ? t('purchasing.receiving.hideUnits') : t('purchasing.receiving.showUnits')}
      </Button>
      <Button kind="link" size="small" onClick={props.onAddDiscrepancy}>
        {t('purchasing.receiving.addDiscrepancy')}
      </Button>
    </div>
  );
}

/** The declared units, when opened, and the discrepancies the line already holds. */
export function LineDetail({ line, expanded }: { line: ReceivingLineState; expanded: boolean }) {
  const t = useMessages();
  return (
    <>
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
                {`${t(kindWords[discrepancy.kind])} · ${quantityText(discrepancy.quantity)} · ${dispositionText(discrepancy.disposition, t)}`}
                {discrepancy.photoFileIds.length === 0
                  ? null
                  : ` · ${t('purchasing.receiving.photos.count', { count: discrepancy.photoFileIds.length })}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
