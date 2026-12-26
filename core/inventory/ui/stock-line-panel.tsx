import { useCallback, useState } from 'react';
import { ErrorState, LoadingState, SectionCard, useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { lineTitle } from './line-title';
import type { MoveAction } from './move-action';
import { StateChip, type StateLabels } from './state-chip';
import type { StockLabelPrintAction } from './stock-label-print-job';
import { StockLineDetail } from './stock-detail';
import type { StockToMove } from './use-move-stock';

/** The line with its handling unit; null when either is not found, such as after a move by someone else. */
async function readStock(api: InventoryReadApi, stockKeyId: string): Promise<StockToMove | null> {
  const line = await api.stockLine(stockKeyId);
  if (line === null) return null;
  if (line.handlingUnit === null) return { line, unit: null };
  const unit = await api.handlingUnit(line.handlingUnit.id);
  return unit === null ? null : { line, unit };
}

interface ChosenLineProps {
  api: InventoryReadApi;
  stockKeyId: string;
  labels: StateLabels;
  move: MoveAction | undefined;
  printAction: StockLabelPrintAction | undefined;
}

function ChosenLine({ api, stockKeyId, labels, move, printAction }: ChosenLineProps) {
  const t = useMessages();
  const [attempt, setAttempt] = useState(0);
  // A new attempt makes a new loader, so Retry reads the line again.
  const loadStock = useCallback(() => {
    void attempt;
    return readStock(api, stockKeyId);
  }, [api, stockKeyId, attempt]);
  const stock = useLoaded(loadStock);

  if (stock.kind === 'loading') {
    return (
      <SectionCard title={t('inventory.detail.title')}>
        <LoadingState />
      </SectionCard>
    );
  }
  if (stock.kind === 'failed' || stock.value === null) {
    return (
      <SectionCard title={t('inventory.detail.title')}>
        <ErrorState
          titleKey="inventory.detail.error"
          onRetry={() => setAttempt((count) => count + 1)}
        />
      </SectionCard>
    );
  }
  const { line } = stock.value;
  return (
    <SectionCard
      title={lineTitle(line)}
      headerEnd={<StateChip stateKey={line.stateKey} labels={labels} />}
    >
      <StockLineDetail api={api} stock={stock.value} move={move} printAction={printAction} />
    </SectionCard>
  );
}

export interface StockLinePanelProps {
  api: InventoryReadApi;
  /** The line to explain; null shows a hint and reads nothing. */
  stockKeyId: string | null;
  labels: StateLabels;
  move?: MoveAction;
  printAction?: StockLabelPrintAction;
}

/** The card beside the stock table: one line's facts, attributes and history. */
export function StockLinePanel({
  api,
  stockKeyId,
  labels,
  move,
  printAction,
}: StockLinePanelProps) {
  const t = useMessages();
  if (stockKeyId === null) {
    return (
      <SectionCard title={t('inventory.detail.title')}>
        <p className="lq-section-note">{t('inventory.detail.hint')}</p>
      </SectionCard>
    );
  }
  return (
    <ChosenLine
      key={stockKeyId}
      api={api}
      stockKeyId={stockKeyId}
      labels={labels}
      move={move}
      printAction={printAction}
    />
  );
}
