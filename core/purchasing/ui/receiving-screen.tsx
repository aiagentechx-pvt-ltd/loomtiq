import {
  purchasingCommandPaths,
  purchasingLimits,
  type ExpectedReceiptDetail,
} from '@loomtiq/contracts';
import {
  ErrorState,
  FormSection,
  formatPlainDate,
  LoadingState,
  ReadOnlyField,
  textOrDash,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DiscrepancyForm, type DiscrepancyDraft } from './discrepancy-form';
import { PhotoPicker } from './photo-picker';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { ReceivingActions } from './receiving-actions';
import { ReceivingLine } from './receiving-line';
import { useReceivingSession, type ReceivingSession } from './receiving-session';
import { UnloadingTimerView } from './unloading-timer';
import { useUnloadingTimer } from './use-unloading-timer';

export interface ReceivingScreenProps {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
}

const receivingCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.inbound' },
  { labelKey: 'nav.purchasing.receipt' },
];

function purchaseOrderLabel(expected: ExpectedReceiptDetail): string {
  const numbers = [
    ...new Set(
      expected.lines
        .map((line) => line.purchaseOrder.number)
        .filter((number): number is string => number !== null && number !== ''),
    ),
  ];
  return textOrDash(numbers.join(', '));
}

function ReceivingSummary({ expected }: { expected: ExpectedReceiptDetail }) {
  return (
    <FormSection titleKey="purchasing.receiving.summary">
      <ReadOnlyField
        labelKey="purchasing.receiving.purchaseOrder"
        value={purchaseOrderLabel(expected)}
      />
      <ReadOnlyField
        labelKey="purchasing.receiving.supplier"
        value={`${expected.supplier.code} ${expected.supplier.name}`}
      />
      <ReadOnlyField
        labelKey="purchasing.receiving.expectedDate"
        value={formatPlainDate(expected.expectedArrivalDate)}
      />
    </FormSection>
  );
}

function ReceivingLines(props: {
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
}) {
  return (
    <FormSection titleKey="purchasing.receiving.lines">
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
            onAddDiscrepancy={() =>
              props.session.setDiscrepancyLineId(line.purchaseOrderLineId)
            }
          />
        ))}
      </div>
    </FormSection>
  );
}

function ReceivingUnloading(props: { api: PurchasingReceivingApi; session: ReceivingSession }) {
  const { session } = props;
  const timer = useUnloadingTimer({
    api: props.api,
    goodsReceiptId: session.goodsReceiptId,
    saveDraft: session.saveDraft,
  });
  return (
    <FormSection titleKey="purchasing.unloading.title">
      <UnloadingTimerView timer={timer} confirmed={session.confirmedNumber !== null} />
    </FormSection>
  );
}

function ReceivingPhotos(props: { session: ReceivingSession }) {
  const t = useMessages();
  const { session } = props;
  const { goodsReceiptId } = session;
  return (
    <FormSection titleKey="purchasing.receiving.photos.title">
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
    </FormSection>
  );
}

function ReceivingWorkspace(props: {
  api: PurchasingReceivingApi;
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  expected: ExpectedReceiptDetail;
}) {
  const t = useMessages();
  const { session, expected } = props;
  const expectedNumber = expected.number ?? t('purchasing.row.unnumbered');
  const discrepancyLine = session.lines.find(
    (line) => line.purchaseOrderLineId === session.discrepancyLineId,
  );
  return (
    <PageFrame
      crumbs={[...receivingCrumbs, { label: expectedNumber }]}
      titleKey="purchasing.receiving.heading"
      titleVars={{ number: expectedNumber }}
    >
      <div className="lq-entity-page">
        <div className="lq-entity-card">
          {session.lines.some((line) => line.needsApproval) && !props.canApprove ? (
            <p>{t('purchasing.receiving.approvalHint')}</p>
          ) : null}
          <ReceivingSummary expected={expected} />
          <ReceivingUnloading api={props.api} session={session} />
          <ReceivingLines session={session} locations={props.locations} />
          <ReceivingPhotos session={session} />
        </div>
        <ReceivingActions
          busy={session.busy}
          confirmedNumber={session.confirmedNumber}
          actionError={session.actionError}
          discardOpen={session.discardOpen}
          discardReason={session.discardReason}
          onDiscardReason={session.setDiscardReason}
          onSave={() => void session.saveDraft()}
          onConfirm={() => void session.confirmReceipt()}
          onAskDiscard={() => session.setDiscardOpen(true)}
          onCancelDiscard={() => session.setDiscardOpen(false)}
          onDiscard={() => void session.discardDraft()}
        />
      </div>
      {discrepancyLine ? (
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
      ) : null}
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
  return (
    <ReceivingWorkspace
      api={api}
      session={session}
      locations={locations}
      reasonOptions={reasonOptions}
      canApprove={canApprove}
      expected={session.loadState.value.expected}
    />
  );
}
