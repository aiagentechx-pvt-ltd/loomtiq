import type { StockLine } from '@loomtiq/contracts';
import { FactList, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { AttributeSection } from './attribute-section';
import type { InventoryReadApi } from './inventory-read-api';
import type { StockLabelPrintAction } from './stock-label-print-job';
import { StockLineActions } from './stock-line-actions';
import { StockLineHistory } from './stock-line-history';
import type { StockLineActionSetup } from './stock-line-offers';
import type { ReasonWords } from './use-hold-reasons';
import type { ChosenStock } from './stock-change-commands';

function LineFields({ line, reasonWords }: { line: StockLine; reasonWords: ReasonWords }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const { handlingUnit } = line;
  const handlingUnitText =
    handlingUnit === null ? textOrDash(null) : `${handlingUnit.code} (${handlingUnit.typeKey})`;
  return (
    <FactList
      entries={[
        {
          key: 'item',
          label: t('inventory.column.item'),
          value: `${line.item.code} ${line.item.name}`,
        },
        {
          key: 'variant',
          label: t('inventory.column.variant'),
          value: textOrDash(line.variant?.label),
        },
        { key: 'lot', label: t('inventory.detail.lot'), value: textOrDash(line.lot?.code) },
        { key: 'handlingUnit', label: t('inventory.detail.handlingUnit'), value: handlingUnitText },
        { key: 'place', label: t('inventory.column.location'), value: line.location.path },
        { key: 'onHand', label: t('inventory.column.onHand'), value: quantityText(line.onHand) },
        {
          key: 'reserved',
          label: t('inventory.detail.reserved'),
          value: quantityText(line.reserved),
        },
        {
          key: 'availableToPromise',
          label: t('inventory.detail.availableToPromise'),
          value: quantityText(line.availableToPromise),
        },
        {
          key: 'status',
          label: t('inventory.detail.status'),
          value: t(`inventory.status.${line.status}`),
        },
        {
          key: 'statusReason',
          label: t('inventory.detail.statusReason'),
          value: textOrDash(line.statusReason === null ? null : reasonWords(line.statusReason)),
        },
        {
          key: 'segment',
          label: t('inventory.detail.segment'),
          value: textOrDash(line.segment?.code),
        },
        {
          key: 'lastMovement',
          label: t('inventory.column.lastMovement'),
          value: formatDateTime(line.lastMovementAt),
        },
      ]}
    />
  );
}

export interface StockLineDetailProps {
  api: InventoryReadApi;
  stock: ChosenStock;
  setup?: StockLineActionSetup;
  reasonWords: ReasonWords;
  printAction?: StockLabelPrintAction;
}

/** One stock line: its fields, its lot and handling unit attributes, and its history. */
export function StockLineDetail({
  api,
  stock,
  setup,
  reasonWords,
  printAction,
}: StockLineDetailProps) {
  const t = useMessages();
  const { line } = stock;
  const { lot, handlingUnit } = line;
  return (
    <div className="lq-detail-section">
      <LineFields line={line} reasonWords={reasonWords} />
      {lot === null ? null : (
        <AttributeSection
          heading={`${t('inventory.detail.lot')} ${lot.code}`}
          attributes={lot.attributes}
        />
      )}
      {handlingUnit === null ? null : (
        <AttributeSection
          heading={`${t('inventory.detail.handlingUnit')} ${handlingUnit.code} (${handlingUnit.typeKey})`}
          attributes={handlingUnit.attributes}
        />
      )}
      <StockLineActions stock={stock} setup={setup} printAction={printAction} />
      <StockLineHistory api={api} stockKeyId={line.stockKeyId} reasonWords={reasonWords} />
    </div>
  );
}
