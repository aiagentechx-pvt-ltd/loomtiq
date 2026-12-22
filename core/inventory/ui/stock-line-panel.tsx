import { useCallback, useState } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import { ErrorState, LoadingState, SectionCard, useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { StateChip, type StateLabels } from './state-chip';
import type { StockLabelPrintAction } from './stock-label-print-job';
import { StockLineDetail } from './stock-detail';

/** The handling unit names the line, else its lot, else its item. */
export function lineTitle(line: StockLine): string {
  return line.handlingUnit?.code ?? line.lot?.code ?? line.item.code;
}

interface ChosenLineProps {
  api: InventoryReadApi;
  stockKeyId: string;
  labels: StateLabels;
  printAction: StockLabelPrintAction | undefined;
}

function ChosenLine({ api, stockKeyId, labels, printAction }: ChosenLineProps) {
  const t = useMessages();
  const [attempt, setAttempt] = useState(0);
  // A new attempt makes a new loader, so Retry reads the line again.
  const loadLine = useCallback(() => {
    void attempt;
    return api.stockLine(stockKeyId);
  }, [api, stockKeyId, attempt]);
  const line = useLoaded(loadLine);

  if (line.kind === 'loading') {
    return (
      <SectionCard title={t('inventory.detail.title')}>
        <LoadingState />
      </SectionCard>
    );
  }
  if (line.kind === 'failed' || line.value === null) {
    return (
      <SectionCard title={t('inventory.detail.title')}>
        <ErrorState
          titleKey="inventory.detail.error"
          onRetry={() => setAttempt((count) => count + 1)}
        />
      </SectionCard>
    );
  }
  return (
    <SectionCard
      title={lineTitle(line.value)}
      headerEnd={<StateChip stateKey={line.value.stateKey} labels={labels} />}
    >
      <StockLineDetail api={api} line={line.value} printAction={printAction} />
    </SectionCard>
  );
}

export interface StockLinePanelProps {
  api: InventoryReadApi;
  /** The line to explain; null shows a hint and reads nothing. */
  stockKeyId: string | null;
  labels: StateLabels;
  printAction?: StockLabelPrintAction;
}

/** The card beside the stock table: one line's facts, attributes and history. */
export function StockLinePanel({ api, stockKeyId, labels, printAction }: StockLinePanelProps) {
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
      printAction={printAction}
    />
  );
}
