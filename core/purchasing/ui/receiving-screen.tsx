import { useState, type ReactNode, type Ref } from 'react';
import {
  purchasingCommandPaths,
  purchasingLimits,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
} from '@loomtiq/contracts';
import { ErrorState, LoadingState, MainAside, SectionCard, Stack } from '@loomtiq/ui/form';
import { PageFrame, translate, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { DocumentHistoryApi } from './document-history-api';
import { ReceivingHistory } from './document-history-section';
import type { PostingState } from './inbound-tile-ports';
import { FlagPackageDialog } from './package-issue-dialog';
import { PackageWeightsSection } from './package-weights-section';
import { PhotoPicker } from './photo-picker';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { ReceivingActionError, ReceivingHeaderActions } from './receiving-actions';
import { ReceivingDiscrepancyDialog } from './receiving-discrepancy-dialog';
import { receivingSubtitle } from './receiving-header-facts';
import { ReceivingLinesTable } from './receiving-lines-table';
import { ReceivingProgress } from './receiving-progress';
import {
  ReceivingApprovalHint,
  ReceivingConfirmedAlert,
  ReceivingReview,
  type ReceivingHeading,
} from './receiving-review';
import { ReceivingSideColumn } from './receiving-side-column';
import { useReceivingSession, type ReceivingSession } from './receiving-session';
import type { ReceivingView } from './receiving-ui-state';
import { useHeadingFocusOnViewChange } from './receiving-view-effects';
import type { SupplierClaimsApi } from './supplier-claims-api';
import { UnloadingScanCard } from './unloading-scan-card';
import { useReceivedPackages, type ReceivedPackagesView } from './use-received-packages';
import { useUnloadingTimer, type UnloadingTimer } from './use-unloading-timer';
import { useWaitingFigures, type WaitingFigures } from './waiting-panel';

export interface ReceivingScreenProps {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
  /** Without it the page offers no earlier claims that the goods could replace. */
  claimsApi?: Pick<SupplierClaimsApi, 'claims'>;
  /** Without it the screen shows no history. */
  historyApi?: DocumentHistoryApi;
  /** A confirmed goods receipt the page names; the open draft is used when there is one. */
  historyGoodsReceiptId?: string;
  /** Without it the side column draws "Print package labels" turned off. */
  onPrintLabels?: () => void;
  /** How the branch's documents stand with the connected system; without it the review says "Not set up". */
  postings?: PostingState;
  /** Which page shows: the receiving page or the review. Without it the screen keeps its own. */
  view?: ReceivingView;
  onViewChange?: (view: ReceivingView) => void;
}

const inboundListPath = '/purchasing/inbound';

const receivingCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.inbound' },
  { labelKey: 'nav.purchasing.receipt' },
];

function receivingHeading(expected: ExpectedReceiptDetail): ReceivingHeading {
  const expectedNumber = expected.number ?? translate('purchasing.row.unnumbered');
  return {
    crumbs: [...receivingCrumbs, { label: expectedNumber }],
    titleVars: { number: expectedNumber, supplier: expected.supplier.name },
    subtitle: receivingSubtitle(expected, (quantities) =>
      translate('purchasing.receiving.expectedTotal', { quantities }),
    ),
  };
}

function ReceivingLines(props: {
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
}) {
  const t = useMessages();
  return (
    <SectionCard title={t('purchasing.receiving.lines')}>
      <ReceivingLinesTable
        lines={props.session.lines}
        locations={props.locations}
        expandedRowKey={props.session.expandedRowKey}
        onExpand={(lineId) =>
          props.session.setExpandedRowKey((current) => (current === lineId ? null : lineId))
        }
        onChange={props.session.updateLine}
        onAddDiscrepancy={props.session.setDiscrepancyRowKey}
        onRemoveDiscrepancy={props.session.removeDiscrepancy}
        discrepanciesLocked={props.session.busy || props.session.confirmed}
      />
    </SectionCard>
  );
}

function ReceivingCounts(props: {
  packages: ReceivedPackagesView;
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
}) {
  const { session } = props;
  return (
    <>
      <ReceivingLines session={session} locations={props.locations} />
      <PackageWeightsSection
        packages={props.packages}
        goodsReceiptId={session.goodsReceiptId}
        confirmed={session.confirmed}
      />
    </>
  );
}

/**
 * Once a visit has been read for this delivery it stays true: the read after confirming returns
 * no charge when the supplier has no waiting terms, and that must not undo "Gate in".
 */
function useGateVisitSeen(expectedReceiptId: string, waiting: WaitingFigures): boolean {
  const [seenFor, setSeenFor] = useState<string | null>(null);
  const visitRead = waiting.kind === 'status' || waiting.kind === 'charge';
  if (visitRead && seenFor !== expectedReceiptId) setSeenFor(expectedReceiptId);
  return visitRead || seenFor === expectedReceiptId;
}

function ReceivingPhotos(props: { session: ReceivingSession }) {
  const t = useMessages();
  const { session } = props;
  const { goodsReceiptId } = session;
  return (
    <SectionCard title={t('purchasing.receiving.photos.title')}>
      <PhotoPicker
        label={t('purchasing.receiving.photos.receiptLabel')}
        list={session.receiptPhotos}
        limitMessage={t('purchasing.receiving.photos.receiptLimit', {
          max: purchasingLimits.photosPerReceiptMax,
        })}
        disabled={session.busy || session.confirmed}
        pathFor={(fileId) =>
          goodsReceiptId === null
            ? null
            : purchasingCommandPaths.goodsReceiptPhoto
                .replace('{goodsReceiptId}', encodeURIComponent(goodsReceiptId))
                .replace('{fileId}', encodeURIComponent(fileId))
        }
      />
    </SectionCard>
  );
}

function ReceivingColumns(props: {
  session: ReceivingSession;
  packages: ReceivedPackagesView;
  locations: readonly { id: string; code: string }[];
  expected: ExpectedReceiptDetail;
  timer: UnloadingTimer;
  waiting: WaitingFigures;
  historyApi?: DocumentHistoryApi;
  historyGoodsReceiptId?: string;
  onPrintLabels?: () => void;
}) {
  const { session, timer, packages } = props;
  return (
    <MainAside
      main={
        <Stack>
          <UnloadingScanCard
            timer={timer}
            waiting={props.waiting}
            packages={packages}
            vehicleRef={props.expected.vehicleRef}
            goodsReceiptId={session.goodsReceiptId}
            confirmed={session.confirmed}
          />
          <ReceivingCounts packages={packages} session={session} locations={props.locations} />
          <ReceivingPhotos session={session} />
          <ReceivingHistory
            api={props.historyApi}
            expectedReceiptId={props.expected.id}
            goodsReceiptId={props.historyGoodsReceiptId}
          />
        </Stack>
      }
      aside={
        <ReceivingSideColumn
          unloading={timer.unloading}
          packages={packages.state.kind === 'ready' ? packages.state.packages.rows : []}
          onPrintLabels={props.onPrintLabels}
        />
      }
    />
  );
}

interface ReceivingWorkspaceProps {
  api: PurchasingReceivingApi;
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  expected: ExpectedReceiptDetail;
  openDraft: GoodsReceiptDetail | null;
  historyApi?: DocumentHistoryApi;
  historyGoodsReceiptId?: string;
  onPrintLabels?: () => void;
  postings?: PostingState;
  afterDiscard: boolean;
}

function ReceivingWorkPage(
  props: ReceivingWorkspaceProps & {
    timer: UnloadingTimer;
    waiting: WaitingFigures;
    packages: ReceivedPackagesView;
    progress: ReactNode;
    startedAt: string | null;
    headingRef: Ref<HTMLHeadingElement>;
  },
) {
  const { session } = props;
  return (
    <PageFrame
      titleKey="purchasing.receiving.heading"
      headingRef={props.headingRef}
      {...receivingHeading(props.expected)}
      actions={
        <ReceivingHeaderActions
          session={session}
          startedAt={props.startedAt}
          hasHeldFlag={props.packages.flagging.held !== null}
        />
      }
    >
      <Stack>
        <ReceivingConfirmedAlert session={session} />
        <ReceivingActionError session={session} />
        <ReceivingApprovalHint session={session} canApprove={props.canApprove} />
        {props.progress}
        <ReceivingColumns
          {...props}
          historyGoodsReceiptId={session.goodsReceiptId ?? props.historyGoodsReceiptId}
        />
      </Stack>
      <ReceivingDiscrepancyDialog
        api={props.api}
        session={session}
        reasonOptions={props.reasonOptions}
      />
      <FlagPackageDialog api={props.api} packages={props.packages} />
    </PageFrame>
  );
}

function ReceivingWorkspace(props: ReceivingWorkspaceProps) {
  const { session, expected } = props;
  const timer = useUnloadingTimer({
    api: props.api,
    goodsReceiptId: session.goodsReceiptId,
    saveDraft: session.saveDraft,
    initialUnloading: props.openDraft?.unloading,
  });
  const waiting = useWaitingFigures({
    api: props.api,
    expectedReceiptId: expected.id,
    // The charge is on the confirmed receipt, so it is read once that receipt could be.
    confirmedReceiptId: session.confirmedNumber === null ? null : session.goodsReceiptId,
  });
  const packages = useReceivedPackages({
    api: props.api,
    goodsReceiptId: session.goodsReceiptId,
    confirmed: session.confirmed,
    issues: session.packageIssues,
  });
  const headingRef = useHeadingFocusOnViewChange({
    reviewShown: session.reviewShown,
    focusAtFirst: props.afterDiscard,
  });
  const hasGateVisit = useGateVisitSeen(expected.id, waiting);
  const startedAt = props.openDraft?.startedAt ?? null;
  const progressOn = (page: 'work' | 'review') => (
    <ReceivingProgress session={session} timer={timer} hasGateVisit={hasGateVisit} page={page} />
  );
  // A review nobody opened, or with no saved draft, has nothing to show, so the receiving page does.
  if (session.reviewShown && session.savedDraft !== null) {
    return (
      <ReceivingReview
        session={session}
        packages={packages}
        headingRef={headingRef}
        draft={session.savedDraft}
        heading={receivingHeading(expected)}
        canApprove={props.canApprove}
        waiting={waiting}
        postings={props.postings}
        startedAt={startedAt}
        progress={progressOn('review')}
      />
    );
  }
  return (
    <ReceivingWorkPage
      {...props}
      timer={timer}
      waiting={waiting}
      packages={packages}
      headingRef={headingRef}
      progress={progressOn('work')}
      startedAt={startedAt}
    />
  );
}

function ReceivedDelivery(props: {
  historyApi?: DocumentHistoryApi;
  expectedReceiptId: string;
  historyGoodsReceiptId?: string;
}) {
  const t = useMessages();
  return (
    <PageFrame crumbs={receivingCrumbs} titleKey="nav.purchasing.receipt">
      <p role="status">{t('purchasing.receiving.alreadyReceived')}</p>
      <a href={inboundListPath}>{t('nav.purchasing.inbound')}</a>
      <ReceivingHistory
        api={props.historyApi}
        expectedReceiptId={props.expectedReceiptId}
        goodsReceiptId={props.historyGoodsReceiptId}
      />
    </PageFrame>
  );
}

type NotReadyKind = 'loading' | 'failed' | 'missing';

function NotReadyState({ kind, onRetry }: { kind: NotReadyKind; onRetry: () => void }) {
  switch (kind) {
    case 'loading':
      return <LoadingState />;
    case 'failed':
      return <ErrorState titleKey="purchasing.receiving.error" onRetry={onRetry} />;
    case 'missing':
      return <ErrorState titleKey="purchasing.receiving.notFound" />;
  }
}

/** The page before there is a delivery to show: it loads, it failed, or there is none. */
function ReceivingNotReady({ kind, onRetry }: { kind: NotReadyKind; onRetry: () => void }) {
  return (
    <PageFrame crumbs={receivingCrumbs} titleKey="nav.purchasing.receipt">
      <NotReadyState kind={kind} onRetry={onRetry} />
    </PageFrame>
  );
}

/**
 * Count goods against an expected receipt, record discrepancies, save and confirm. A discard starts
 * all of it again under a new key, so that nothing of the discarded draft can be sent.
 */
export function ReceivingScreen(props: ReceivingScreenProps) {
  const [discardCount, setDiscardCount] = useState(0);
  return (
    <ReceivingOfOneDraft
      key={discardCount}
      {...props}
      afterDiscard={discardCount > 0}
      // From this count, so that a second answer to the same discard does not start the page again.
      onDiscarded={() => setDiscardCount(discardCount + 1)}
    />
  );
}

/** The page from the load of the delivery to the confirm or the discard. */
function ReceivingOfOneDraft({
  api,
  expectedReceiptId,
  defaultLocationId,
  locations,
  reasonOptions,
  canApprove,
  onConfirmed,
  claimsApi,
  onPrintLabels,
  postings,
  view,
  onViewChange,
  afterDiscard,
  onDiscarded,
  ...history
}: ReceivingScreenProps & { afterDiscard: boolean; onDiscarded: () => void }) {
  const session = useReceivingSession({
    api,
    expectedReceiptId,
    defaultLocationId,
    onConfirmed,
    claimsApi,
    view,
    onViewChange,
    onDiscarded,
  });
  if (session.loadState.kind !== 'ready') {
    return <ReceivingNotReady kind={session.loadState.kind} onRetry={session.reload} />;
  }
  const { expected, draft } = session.loadState.value;
  if (expected.status === 'received') {
    return <ReceivedDelivery {...history} expectedReceiptId={expected.id} />;
  }
  return (
    <ReceivingWorkspace
      api={api}
      session={session}
      locations={locations}
      reasonOptions={reasonOptions}
      canApprove={canApprove}
      expected={expected}
      openDraft={draft}
      onPrintLabels={onPrintLabels}
      postings={postings}
      afterDiscard={afterDiscard}
      {...history}
    />
  );
}
