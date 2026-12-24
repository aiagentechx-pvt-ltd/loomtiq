import { useCallback, useEffect } from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
  StackedMeter,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { stateSharesOf, type StateShare } from './state-shares';

/** How the card's read stands, with the shares it shows once it is ready. */
export type StockShareRead = ReturnType<typeof useLoaded<StateShare[]>>;

export interface StockShareCardProps {
  api: Pick<InventoryReadApi, 'stockSummary' | 'stockStateLabels'>;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Called by Try again after a failed read; the app then mounts the card anew. */
  onRetry: () => void;
  /**
   * Called with the card's read while it loads and again when it changes, so that a page can save the
   * figures the card shows. Wrap it in `useCallback`: a new function is called with the same read again.
   */
  onRead?: (read: StockShareRead) => void;
}

function ShareBody({ api, onOpenState, onRetry, onRead }: StockShareCardProps) {
  const t = useMessages();
  const load = useCallback(async () => {
    const [summary, labels] = await Promise.all([api.stockSummary({}), api.stockStateLabels()]);
    return stateSharesOf(summary, labels.states);
  }, [api]);
  const shares = useLoaded(load);
  useEffect(() => {
    onRead?.(shares);
  }, [onRead, shares]);

  if (shares.kind === 'loading') {
    return <LoadingState />;
  }
  if (shares.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />;
  }
  if (shares.value.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.home.empty" compact />;
  }
  return (
    <>
      <StackedMeter
        size="large"
        legend
        segments={shares.value.map(({ stateKey, label, tone, length, shownPercent }) => ({
          tone: tone ?? 'neutral',
          label,
          percent: length,
          value: `${shownPercent}%`,
          onOpen: () => {
            onOpenState(stateKey);
          },
        }))}
      />
      <p className="lq-section-note">{t('inventory.shareByState.note')}</p>
    </>
  );
}

/** Each state's share of the stock lines, as one bar. A state opens from its word below the bar. */
export function StockShareCard(props: StockShareCardProps) {
  const t = useMessages();
  return (
    <SectionCard
      variant="plain"
      title={t('inventory.shareByState.title')}
      headerEnd={t('inventory.shareByState.measure')}
    >
      <ShareBody {...props} />
    </SectionCard>
  );
}
