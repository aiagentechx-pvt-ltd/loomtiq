import type { StockCountSheet } from '@loomtiq/contracts';
import {
  Button,
  ErrorState,
  FactList,
  InlineAlert,
  LoadingState,
  PlanTableCard,
  StatusChip,
  formatBranchDateTime,
  useLoaded,
  type FactListEntry,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { useCallback, useState } from 'react';
import { CountEntryTable } from './count-entry-table';
import type { StockCountApi } from './stock-count-api';
import { useRecordCounts } from './use-record-counts';

export interface StockCountScreenProps {
  api: StockCountApi;
  stockCountId: string;
  /** The user holds permission to record counted quantities. */
  canRecord: boolean;
  canReview: boolean;
  canCancel: boolean;
  /** The stock counts list; the host owns routes. */
  listHref: string;
}

function stateTone(state: StockCountSheet['state']) {
  if (state === 'posted') {
    return 'success' as const;
  }
  if (state === 'cancelled') {
    return 'neutral' as const;
  }
  return 'warning' as const;
}

function CountStateTag({ state }: { state: StockCountSheet['state'] }) {
  const t = useMessages();
  return (
    <StatusChip tone={stateTone(state)}>{t(`inventory.stockCount.state.${state}`)}</StatusChip>
  );
}

function FinishLabel({ left }: { left: number }) {
  const t = useMessages();
  if (left === 0) {
    return t('inventory.stockCount.finish');
  }
  if (left === 1) {
    return t('inventory.stockCount.finish.leftOne');
  }
  return t('inventory.stockCount.finish.leftMany', { count: left });
}

function CountHeader({ sheet, listHref }: { sheet: StockCountSheet; listHref: string }) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const placeCodes = sheet.places.map((place) => place.code).join(', ');
  const entries: FactListEntry[] = [
    { key: 'number', label: t('inventory.stockCount.header.number'), value: sheet.number },
    {
      key: 'state',
      label: t('inventory.stockCount.header.state'),
      value: <CountStateTag state={sheet.state} />,
    },
    { key: 'places', label: t('inventory.stockCount.header.places'), value: placeCodes },
    {
      key: 'frozen',
      label: t('inventory.stockCount.header.frozenSince'),
      value: formatBranchDateTime(sheet.frozenAt, timeZone),
    },
  ];
  if (sheet.blind) {
    entries.push({
      key: 'blind',
      label: t('inventory.stockCount.header.kind'),
      value: <StatusChip tone="neutral">{t('inventory.stockCount.header.blind')}</StatusChip>,
    });
  }
  return (
    <>
      <p>
        <a className="lq-code-link" href={listHref}>
          {t('inventory.stockCount.toList')}
        </a>
      </p>
      <FactList entries={entries} />
    </>
  );
}

function CountToolbar({ counts }: { counts: ReturnType<typeof useRecordCounts> }) {
  const t = useMessages();
  return (
    <>
      <Button busy={counts.isSaving} disabled={!counts.canSave} onClick={() => void counts.save()}>
        {t('inventory.stockCount.save')}
      </Button>
      <Button
        primary
        busy={counts.isFinishing}
        disabled={!counts.canFinish}
        onClick={() => void counts.finish()}
      >
        <FinishLabel left={counts.linesLeft} />
      </Button>
    </>
  );
}

function StockCountBody({
  api,
  sheet,
  canRecord,
  canReview,
  listHref,
  onReload,
  tablePage,
  onTablePage,
}: Omit<StockCountScreenProps, 'stockCountId'> & {
  sheet: StockCountSheet;
  onReload: () => void;
  tablePage: number;
  onTablePage: (page: number) => void;
}) {
  const t = useMessages();
  const counts = useRecordCounts({ api, sheet, canRecord, onSaved: onReload });
  const waitingReview = sheet.state === 'review' && !canReview;

  return (
    <>
      <CountHeader sheet={sheet} listHref={listHref} />
      {waitingReview ? (
        <InlineAlert tone="info" title={t('inventory.stockCount.waitingReview')} />
      ) : null}
      {counts.failure === null ? null : <InlineAlert tone="error" title={counts.failure} />}
      <PlanTableCard
        label={t('inventory.stockCount.table')}
        toolbar={counts.editable ? <CountToolbar counts={counts} /> : null}
      >
        <CountEntryTable
          lines={sheet.lines}
          blind={sheet.blind}
          editable={counts.editable}
          quantityLocked={counts.quantityLocked}
          page={tablePage}
          onPage={onTablePage}
          quantityOf={counts.quantityOf}
          problemOf={counts.problemOf}
          onQuantity={counts.setQuantity}
        />
      </PlanTableCard>
    </>
  );
}

/** Enter counted quantities line by line, save them, and finish counting. */
export function StockCountScreen({ stockCountId, api, ...permissions }: StockCountScreenProps) {
  const [reloadToken, setReloadToken] = useState(0);
  const [tablePage, setTablePage] = useState(0);
  const load = useCallback(async () => {
    void reloadToken;
    return api.sheet(stockCountId);
  }, [api, reloadToken, stockCountId]);
  const state = useLoaded(load);
  const reload = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed' || state.value === null) {
    return <ErrorState titleKey="inventory.stockCount.sheet.error.load" />;
  }
  return (
    <StockCountBody
      api={api}
      sheet={state.value}
      onReload={reload}
      tablePage={tablePage}
      onTablePage={setTablePage}
      {...permissions}
    />
  );
}
