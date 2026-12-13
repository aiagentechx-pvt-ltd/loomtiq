import { useCallback, useState } from 'react';
import type { DispositionResult, WorklistRow } from '@loomtiq/contracts';
import { EmptyState, ErrorState, LoadingState, useLoaded } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DecisionEffect } from './decision-effect';
import { DecisionForm } from './decision-form';
import type { QualityDecisionApi } from './quality-read-api';
import { ReceivingFindingsSection } from './receiving-findings';
import { RequestSummary } from './request-summary';

export interface DispositionScreenProps {
  api: QualityDecisionApi;
  requestId: string;
  /** The user's `quality.disposition.save` right. */
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
}

const DECIDABLE_STATES = ['ready', 'awaiting_decision'];

const dispositionCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
  { labelKey: 'nav.quality.disposition' },
];

function DispositionBody({
  api,
  row,
  canDecide,
  onDecided,
}: {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
}) {
  const t = useMessages();
  // A decision made on this page leaves the row as loaded, so the panel would describe a choice already made.
  const [decidedHere, setDecidedHere] = useState(false);
  const isDecidable = DECIDABLE_STATES.includes(row.state);
  const statusKey =
    row.state === 'requested'
      ? 'quality.disposition.waitingForMaterial'
      : 'quality.disposition.alreadyDecided';
  return (
    <PageFrame
      crumbs={[...dispositionCrumbs, { label: row.number }]}
      titleKey="quality.disposition.heading"
      titleVars={{ number: row.number }}
    >
      <div className="lq-entity-page">
        <div className="lq-entity-card">
          <RequestSummary row={row} />
          <ReceivingFindingsSection api={api} requestId={row.requestId} />
          {isDecidable ? null : <p role="status">{t(statusKey)}</p>}
          {isDecidable && !decidedHere ? <DecisionEffect row={row} /> : null}
        </div>
        {isDecidable && canDecide ? (
          <DecisionForm
            api={api}
            row={row}
            onDecided={(result) => {
              setDecidedHere(true);
              onDecided(result);
            }}
          />
        ) : null}
      </div>
    </PageFrame>
  );
}

/** One inspection request and the decision on it: release the lot, or reject it with a reason. */
export function DispositionScreen({
  api,
  requestId,
  canDecide,
  onDecided,
}: DispositionScreenProps) {
  const load = useCallback(() => api.request(requestId), [api, requestId]);
  const loaded = useLoaded(load);
  if (loaded.kind === 'loading') {
    return (
      <PageFrame crumbs={dispositionCrumbs} titleKey="nav.quality.disposition">
        <LoadingState />
      </PageFrame>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <PageFrame crumbs={dispositionCrumbs} titleKey="nav.quality.disposition">
        <ErrorState titleKey="quality.disposition.error.load" />
      </PageFrame>
    );
  }
  const row = loaded.value;
  if (row === null) {
    return (
      <PageFrame crumbs={dispositionCrumbs} titleKey="nav.quality.disposition">
        <EmptyState kind="no-match" titleKey="quality.disposition.notFound" />
      </PageFrame>
    );
  }
  return (
    <DispositionBody api={api} row={row} canDecide={canDecide} onDecided={onDecided} />
  );
}
