import { useCallback } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import {
  ErrorState,
  LoadingState,
  quantityText,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { AttributeSection } from './attribute-section';
import type { InventoryReadApi } from './inventory-read-api';
import { LedgerSection } from './ledger-section';
import { StateChip, type StateLabels } from './state-chip';

function LineFields({ line, labels }: { line: StockLine; labels: StateLabels }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <dl className="lq-detail-list">
      <dt>{t('inventory.column.item')}</dt>
      <dd>{`${line.item.code} ${line.item.name}`}</dd>
      <dt>{t('inventory.column.variant')}</dt>
      <dd>{textOrDash(line.variant?.label)}</dd>
      <dt>{t('inventory.column.location')}</dt>
      <dd>{line.location.path}</dd>
      <dt>{t('inventory.column.state')}</dt>
      <dd>
        <StateChip stateKey={line.stateKey} labels={labels} />
      </dd>
      <dt>{t('inventory.detail.status')}</dt>
      <dd>{t(`inventory.status.${line.status}`)}</dd>
      <dt>{t('inventory.detail.statusReason')}</dt>
      <dd>{textOrDash(line.statusReason)}</dd>
      <dt>{t('inventory.detail.segment')}</dt>
      <dd>{textOrDash(line.segment?.code)}</dd>
      <dt>{t('inventory.column.onHand')}</dt>
      <dd className="lq-qty">{quantityText(line.onHand)}</dd>
      <dt>{t('inventory.detail.reserved')}</dt>
      <dd className="lq-qty">{quantityText(line.reserved)}</dd>
      <dt>{t('inventory.detail.availableToPromise')}</dt>
      <dd className="lq-qty">{quantityText(line.availableToPromise)}</dd>
      <dt>{t('inventory.column.lastMovement')}</dt>
      <dd>{formatDateTime(line.lastMovementAt)}</dd>
    </dl>
  );
}

function LineDetail({
  api,
  line,
  labels,
}: {
  api: InventoryReadApi;
  line: StockLine;
  labels: StateLabels;
}) {
  const t = useMessages();
  const { lot, handlingUnit } = line;
  return (
    <div className="lq-detail-section">
      <LineFields line={line} labels={labels} />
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
      <LedgerSection api={api} stockKeyId={line.stockKeyId} />
    </div>
  );
}

export interface StockDetailProps {
  api: InventoryReadApi;
  stockKeyId: string;
  labels: StateLabels;
}

/** One stock line: its fields, its lot and handling unit attributes, and its ledger. */
export function StockDetail({ api, stockKeyId, labels }: StockDetailProps) {
  const loadLine = useCallback(() => api.stockLine(stockKeyId), [api, stockKeyId]);
  const line = useLoaded(loadLine);

  if (line.kind === 'loading') {
    return <LoadingState />;
  }
  if (line.kind === 'failed' || line.value === null) {
    return <ErrorState titleKey="inventory.detail.error" />;
  }
  return <LineDetail api={api} line={line.value} labels={labels} />;
}
