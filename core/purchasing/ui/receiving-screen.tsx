import { useState } from 'react';
import {
  purchasingCommandPaths,
  purchasingLimits,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
} from '@loomtiq/contracts';
import { ErrorState, LoadingState, MainAside, SectionCard, Stack, Steps } from '@loomtiq/ui/form';
import { PageFrame, translate, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DiscrepancyForm, type DiscrepancyDraft } from './discrepancy-form';
import type { DocumentHistoryApi } from './document-history-api';
import { ReceivingHistory } from './document-history-section';
import { PackageWeightsSection } from './package-weights-section';
import { PhotoPicker } from './photo-picker';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { ReceivingActions } from './receiving-actions';
import { receivingSubtitle, savedStampOf } from './receiving-header-facts';
import { ReceivingLine } from './receiving-line';
import { ReceivingSideColumn } from './receiving-side-column';
import { receivingStepOrder, receivingStepStates } from './receiving-steps';
import { useReceivingSession, type ReceivingSession } from './receiving-session';
import { UnloadingTimerView } from './unloading-timer';
import { useReceivedPackages, type ReceivedPackagesView } from './use-received-packages';
import { useUnloadingTimer, type UnloadingTimer } from './use-unloading-timer';
import { useWaitingFigures, WaitingPanel, type WaitingFigures } from './waiting-panel';

export interface ReceivingScreenProps {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
  /** Without it the screen shows no history. */
  historyApi?: DocumentHistoryApi;
  /** A confirmed goods receipt the page names; the open draft is used when there is one. */
  historyGoodsReceiptId?: string;
  /** Without it the side column draws "Print package labels" turned off. */
  onPrintLabels?: () => void;
}

const inboundListPath = '/purchasing/inbound';

const receivingCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.inbound' },
  { labelKey: 'nav.purchasing.receipt' },
];

function SavedStamp(props: { savedAt: string | null; startedAt: string | null }) {
  const t = useMessages();
  const clock = useBranchClock();
  const stamp = savedStampOf(props.savedAt, props.startedAt);
  return (
    <span role="status" className="lq-section-note">
      {t(stamp.key, { time: stamp.at === null ? '' : clock.formatTime(stamp.at) })}
    </span>
  );
}

function receivingHeading(
  expected: ExpectedReceiptDetail,
  savedAt: string | null,
  startedAt: string | null,
) {
  const expectedNumber = expected.number ?? translate('purchasing.row.unnumbered');
  return {
    crumbs: [...receivingCrumbs, { label: expectedNumber }],
    titleVars: { number: expectedNumber, supplier: expected.supplier.name },
    subtitle: receivingSubtitle(expected, (quantities) =>
      translate('purchasing.receiving.expectedTotal', { quantities }),
    ),
    actions: <SavedStamp savedAt={savedAt} startedAt={startedAt} />,
  };
}

function ReceivingLines(props: {
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
}) {
  const t = useMessages();
  return (
    <SectionCard title={t('purchasing.receiving.lines')}>
      <div className="lq-receiving-lines lq-field-wide">
        {props.session.lines.map((line) => (
          <ReceivingLine
            key={line.purchaseOrderLineId}
            line={line}
            locations={props.locations}
            expanded={props.session.expandedLine === line.purchaseOrderLineId}
            onExpand={() =>
              props.session.setExpandedLine((current) =>
                current === line.purchaseOrderLineId ? null : line.purchaseOrderLineId,
              )
            }
            onChange={props.session.updateLine}
            onAddDiscrepancy={() => props.session.setDiscrepancyLineId(line.purchaseOrderLineId)}
          />
        ))}
      </div>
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
        confirmed={session.confirmedNumber !== null}
      />
    </>
  );
}

function ReceivingUnloading(props: {
  timer: UnloadingTimer;
  session: ReceivingSession;
  waiting: WaitingFigures;
}) {
  const t = useMessages();
  const { session, timer } = props;
  return (
    <SectionCard title={t('purchasing.unloading.title')}>
      <UnloadingTimerView timer={timer} confirmed={session.confirmedNumber !== null} />
      <WaitingPanel figures={props.waiting} />
    </SectionCard>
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

function ReceivingProgress(props: {
  session: ReceivingSession;
  timer: UnloadingTimer;
  hasGateVisit: boolean;
}) {
  const t = useMessages();
  const states = receivingStepStates({
    hasGateVisit: props.hasGateVisit,
    confirmedNumber: props.session.confirmedNumber,
    lines: props.session.lines,
    unloadingState: props.timer.unloading.state,
  });
  return (
    <nav aria-label={t('purchasing.receiving.step.label')}>
      <Steps
        look="pills"
        steps={receivingStepOrder.map((key) => ({
          key,
          label: t(`purchasing.receiving.step.${key}`),
          state: states[key],
        }))}
      />
    </nav>
  );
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
        disabled={session.busy || session.confirmedNumber !== null}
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

function ReceivingDiscrepancyDialog(props: {
  api: PurchasingReceivingApi;
  session: ReceivingSession;
  reasonOptions: readonly { code: string; label: string }[];
}) {
  const { session } = props;
  const discrepancyLine = session.lines.find(
    (line) => line.purchaseOrderLineId === session.discrepancyLineId,
  );
  if (!discrepancyLine) return null;
  return (
    <DiscrepancyForm
      open
      unit={discrepancyLine.expectedQuantity.unit}
      reasonOptions={props.reasonOptions}
      uploadPhoto={(file) => props.api.uploadPhoto(file)}
      photoLimit={session.discrepancyPhotoLimit}
      onCancel={() => session.setDiscrepancyLineId(null)}
      onAdd={(discrepancy: DiscrepancyDraft) => {
        session.addDiscrepancy(discrepancyLine.purchaseOrderLineId, discrepancy);
      }}
    />
  );
}

function ReceivingActionBar(props: { session: ReceivingSession }) {
  const { session } = props;
  return (
    <ReceivingActions
      busy={session.busy}
      confirmedNumber={session.confirmedNumber}
      actionError={session.actionError}
      discardOpen={session.discardOpen}
      discardReason={session.discardReason}
      reloadable={session.draftAlreadyOpen}
      onReload={session.reload}
      onDiscardReason={session.setDiscardReason}
      onSave={() => void session.saveDraft()}
      onConfirm={() => void session.confirmReceipt()}
      onAskDiscard={() => session.setDiscardOpen(true)}
      onCancelDiscard={() => session.setDiscardOpen(false)}
      onDiscard={() => void session.discardDraft()}
    />
  );
}

function ReceivingColumns(props: {
  api: PurchasingReceivingApi;
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
  expected: ExpectedReceiptDetail;
  timer: UnloadingTimer;
  waiting: WaitingFigures;
  historyApi?: DocumentHistoryApi;
  historyGoodsReceiptId?: string;
  onPrintLabels?: () => void;
}) {
  const { session, timer } = props;
  const packages = useReceivedPackages({
    api: props.api,
    goodsReceiptId: session.goodsReceiptId,
    confirmed: session.confirmedNumber !== null,
  });
  return (
    <MainAside
      main={
        <Stack>
          <ReceivingUnloading timer={timer} session={session} waiting={props.waiting} />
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
        <ReceivingSideColumn unloading={timer.unloading} onPrintLabels={props.onPrintLabels} />
      }
    />
  );
}

function ReceivingWorkspace(props: {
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
}) {
  const t = useMessages();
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
    confirmedReceiptId: session.confirmedNumber === null ? null : session.goodsReceiptId,
  });
  const hasGateVisit = useGateVisitSeen(expected.id, waiting);
  const startedAt = session.draftDiscarded ? null : (props.openDraft?.startedAt ?? null);
  return (
    <PageFrame
      titleKey="purchasing.receiving.heading"
      {...receivingHeading(expected, session.savedAt, startedAt)}
    >
      <Stack>
        {session.lines.some((line) => line.needsApproval) && !props.canApprove ? (
          <p>{t('purchasing.receiving.approvalHint')}</p>
        ) : null}
        <ReceivingProgress session={session} timer={timer} hasGateVisit={hasGateVisit} />
        <ReceivingColumns
          {...props}
          timer={timer}
          waiting={waiting}
          historyGoodsReceiptId={session.goodsReceiptId ?? props.historyGoodsReceiptId}
        />
      </Stack>
      {/* Its own entity page so the bar keeps the sticky look; RCV-U7 replaces it. */}
      <div className="lq-entity-page">
        <ReceivingActionBar session={session} />
      </div>
      <ReceivingDiscrepancyDialog
        api={props.api}
        session={session}
        reasonOptions={props.reasonOptions}
      />
    </PageFrame>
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

/** Count goods against an expected receipt, record discrepancies, save and confirm. */
export function ReceivingScreen({
  api,
  expectedReceiptId,
  defaultLocationId,
  locations,
  reasonOptions,
  canApprove,
  onConfirmed,
  onPrintLabels,
  ...history
}: ReceivingScreenProps) {
  const session = useReceivingSession({
    api,
    expectedReceiptId,
    defaultLocationId,
    onConfirmed,
  });
  if (session.loadState.kind === 'loading') {
    return (
      <PageFrame crumbs={receivingCrumbs} titleKey="nav.purchasing.receipt">
        <LoadingState />
      </PageFrame>
    );
  }
  if (session.loadState.kind === 'failed') {
    return (
      <PageFrame crumbs={receivingCrumbs} titleKey="nav.purchasing.receipt">
        <ErrorState titleKey="purchasing.receiving.error" />
      </PageFrame>
    );
  }
  if (session.loadState.kind === 'missing') {
    return (
      <PageFrame crumbs={receivingCrumbs} titleKey="nav.purchasing.receipt">
        <ErrorState titleKey="purchasing.receiving.notFound" />
      </PageFrame>
    );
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
      {...history}
    />
  );
}
