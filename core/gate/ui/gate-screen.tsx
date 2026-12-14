import { useCallback, useEffect, useState } from 'react';
import type { GateVisit, WaitingStatus } from '@loomtiq/contracts';
import { ErrorState, LoadingState, PlanTableCard } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { FindGatePass } from './arrival-scan';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInForm } from './gate-in-form';
import { OnSiteTable } from './on-site-table';

/**
 * Waiting figures refresh on load, after each action, and on this interval while the tab is
 * visible; a hidden tab asks for nothing and refreshes once when it is shown again.
 */
export const WAITING_REFRESH_MS = 60_000;

export type LoadWaiting = (
  expectedReceiptIds: readonly string[],
) => Promise<readonly WaitingStatus[]>;

export interface GateScreenProps {
  api: GateApi;
  expectedReceiptChoices: readonly ExpectedReceiptChoice[];
  loadWaiting: LoadWaiting;
  /** The host's gate pass lookup; without it the form has no scan field. */
  findGatePass?: FindGatePass;
  canRecordGateIn: boolean;
  canRecordGateOut: boolean;
}

const gateCrumbs: Crumb[] = [{ labelKey: 'nav.purchasing' }, { labelKey: 'nav.purchasing.gate' }];

type LoadState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; visits: readonly GateVisit[] };

function waitingMap(rows: readonly WaitingStatus[]): Map<string, WaitingStatus> {
  return new Map(rows.map((row) => [row.expectedReceiptId, row]));
}

function useOnSiteLoad(api: GateApi, loadWaiting: LoadWaiting) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [waitingByReceipt, setWaitingByReceipt] = useState<Map<string, WaitingStatus>>(
    () => new Map(),
  );

  const loadAll = useCallback(
    async (mode: 'full' | 'quiet') => {
      if (mode === 'full') setLoad({ kind: 'loading' });
      try {
        const page = await api.onSite();
        const ids = page.rows.flatMap((visit) =>
          visit.expectedReceipts.map((receipt) => receipt.id),
        );
        const waiting = ids.length > 0 ? await loadWaiting(ids) : [];
        setWaitingByReceipt(waitingMap(waiting));
        setLoad({ kind: 'ready', visits: page.rows });
      } catch {
        if (mode === 'full') setLoad({ kind: 'failed' });
      }
    },
    [api, loadWaiting],
  );

  useEffect(() => {
    void loadAll('full');
  }, [loadAll]);

  useEffect(() => {
    const refreshWhileVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void loadAll('quiet');
    };
    const timer = window.setInterval(refreshWhileVisible, WAITING_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshWhileVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhileVisible);
    };
  }, [loadAll]);

  return { load, waitingByReceipt, loadAll };
}

function OnSiteSection(props: {
  api: GateApi;
  load: LoadState;
  waitingByReceipt: ReadonlyMap<string, WaitingStatus>;
  canRecordGateOut: boolean;
  onRefresh: () => void;
  onRetry: () => void;
}) {
  const t = useMessages();
  const visits = props.load.kind === 'ready' ? props.load.visits : [];
  return (
    <section aria-labelledby="gate-on-site-heading">
      <div className="lq-card-toolbar">
        <h2 id="gate-on-site-heading">{t('gate.onSite.title')}</h2>
        {props.load.kind === 'ready' ? (
          <p>{t('gate.onSite.count', { count: visits.length })}</p>
        ) : null}
      </div>
      {props.load.kind === 'loading' ? <LoadingState /> : null}
      {props.load.kind === 'failed' ? (
        <ErrorState titleKey="gate.onSite.loadFailed" onRetry={props.onRetry} />
      ) : null}
      {props.load.kind === 'ready' ? (
        <PlanTableCard label={t('gate.onSite.title')}>
          <OnSiteTable
            api={props.api}
            visits={visits}
            waitingByReceipt={props.waitingByReceipt}
            canRecordGateOut={props.canRecordGateOut}
            onChanged={props.onRefresh}
          />
        </PlanTableCard>
      ) : null}
    </section>
  );
}

/**
 * Gate entry: new gate-in, and the vehicles on site with waiting figures.
 * Purchasing data arrives only through `expectedReceiptChoices` and `loadWaiting`.
 */
export function GateScreen({
  api,
  expectedReceiptChoices,
  loadWaiting,
  findGatePass,
  canRecordGateIn,
  canRecordGateOut,
}: GateScreenProps) {
  const { load, waitingByReceipt, loadAll } = useOnSiteLoad(api, loadWaiting);
  const refresh = useCallback(() => {
    void loadAll('quiet');
  }, [loadAll]);

  return (
    <PageFrame crumbs={gateCrumbs} titleKey="gate.title">
      {canRecordGateIn ? (
        <GateInForm
          api={api}
          choices={expectedReceiptChoices}
          findGatePass={findGatePass}
          onRecorded={refresh}
        />
      ) : null}
      <OnSiteSection
        api={api}
        load={load}
        waitingByReceipt={waitingByReceipt}
        canRecordGateOut={canRecordGateOut}
        onRefresh={refresh}
        onRetry={() => void loadAll('full')}
      />
    </PageFrame>
  );
}
