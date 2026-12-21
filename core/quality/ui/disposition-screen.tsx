import { useCallback, useState } from 'react';
import type { DispositionResult, WorklistRow } from '@loomtiq/contracts';
import {
  ColumnPair,
  EmptyState,
  ErrorState,
  LoadingState,
  Stack,
  StatusChip,
  useLoaded,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DecisionEffect } from './decision-effect';
import { DecisionForm } from './decision-form';
import type { DecidableChoice } from './disposition-options';
import { DecisionTiles } from './decision-tiles';
import {
  decisionStateKey,
  decisionSubtitle,
  isDecisionNeeded,
  type DecisionSubtitleText,
} from './decision-header-facts';
import type { QualityDecisionApi } from './quality-read-api';
import { ReceivingFindingsSection } from './receiving-findings';
import { RequestChips } from './request-chips';
import { TestResultsCard } from './test-results-card';

export interface DispositionScreenProps {
  api: QualityDecisionApi;
  requestId: string;
  /** The user's `quality.disposition.save` right. */
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
}

const dispositionCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
  { labelKey: 'nav.quality.disposition' },
];

interface DecisionColumnsProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  choice: DecidableChoice;
  onChoiceChange: (choice: DecidableChoice) => void;
  isDecidedHere: boolean;
  onDecided: (result: DispositionResult) => void;
}

/** The Disposition card beside What this changes. The pair stays mounted so a decision made here keeps its message. */
function DecisionColumns({
  api,
  row,
  canDecide,
  choice,
  onChoiceChange,
  isDecidedHere,
  onDecided,
}: DecisionColumnsProps) {
  return (
    <ColumnPair
      first={
        canDecide ? (
          <DecisionForm
            api={api}
            row={row}
            choice={choice}
            onChoiceChange={onChoiceChange}
            onDecided={onDecided}
          />
        ) : null
      }
      second={isDecidedHere ? null : <DecisionEffect row={row} choice={choice} />}
    />
  );
}

function subtitleText(t: ReturnType<typeof useMessages>): DecisionSubtitleText {
  return {
    due: (date) => t('quality.disposition.due', { date }),
    at: (place) => t('quality.place.at', place),
    units: (count) => t('quality.disposition.units', { count }),
  };
}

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
  const [choice, setChoice] = useState<DecidableChoice>('release');
  const isDecidable = isDecisionNeeded(row.state);
  const statusKey =
    row.state === 'requested'
      ? 'quality.disposition.waitingForMaterial'
      : 'quality.disposition.alreadyDecided';
  return (
    <PageFrame
      crumbs={[...dispositionCrumbs, { label: row.number }]}
      titleKey="quality.disposition.heading"
      titleVars={{ lot: row.lot.code }}
      subtitle={decisionSubtitle(row, subtitleText(t))}
      actions={
        <div className="lq-page-actions">
          <StatusChip tone={isDecidable && !decidedHere ? 'warning' : 'info'}>
            {t(decidedHere ? 'quality.state.decided' : decisionStateKey(row.state))}
          </StatusChip>
          <RequestChips row={row} />
        </div>
      }
    >
      <Stack>
        <DecisionTiles />
        <TestResultsCard />
        <ReceivingFindingsSection api={api} requestId={row.requestId} />
        {isDecidable ? null : <p role="status">{t(statusKey)}</p>}
        {isDecidable ? (
          <DecisionColumns
            api={api}
            row={row}
            canDecide={canDecide}
            choice={choice}
            onChoiceChange={setChoice}
            isDecidedHere={decidedHere}
            onDecided={(result) => {
              setDecidedHere(true);
              onDecided(result);
            }}
          />
        ) : null}
      </Stack>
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
  return <DispositionBody api={api} row={row} canDecide={canDecide} onDecided={onDecided} />;
}
