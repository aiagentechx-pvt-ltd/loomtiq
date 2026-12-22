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
import { PageFrame, useMessages, type Crumb, type MessageKey } from '@loomtiq/ui/shell';
import { DecisionEffect } from './decision-effect';
import { DecisionForm } from './decision-form';
import { releaseBlock, type DecidableChoice, type ReleaseBlock } from './disposition-options';
import { DecisionTiles } from './decision-tiles';
import {
  decisionStateKey,
  decisionSubtitle,
  isDecisionNeeded,
  type DecisionSubtitleText,
} from './decision-header-facts';
import { useInspectionView, type InspectionReads } from './inspection-view';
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
  /** The inspection reads; without them the screen shows no results, as before inspections existed. */
  inspectionApi?: InspectionReads;
}

const releaseBlockWords = {
  lot_failed: 'quality.disposition.release.blocked.lot',
  unit_failed: 'quality.disposition.release.blocked.unit',
} as const satisfies Record<ReleaseBlock, MessageKey>;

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
  /** Why Release is turned off, or null. */
  releaseBlockedWords: string | null;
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
  releaseBlockedWords,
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
            releaseBlockedWords={releaseBlockedWords}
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

function HeaderChips({ row, decidedHere }: { row: WorklistRow; decidedHere: boolean }) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <StatusChip tone={isDecisionNeeded(row.state) && !decidedHere ? 'warning' : 'info'}>
        {t(decidedHere ? 'quality.state.decided' : decisionStateKey(row.state))}
      </StatusChip>
      <RequestChips row={row} />
    </div>
  );
}

function DispositionBody({
  api,
  row,
  canDecide,
  onDecided,
  inspectionApi,
}: {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
  inspectionApi: InspectionReads | undefined;
}) {
  const t = useMessages();
  const inspection = useInspectionView(inspectionApi, row.requestId);
  const view = inspection.kind === 'ready' ? inspection.view : null;
  const block = releaseBlock(view?.run ?? null);
  const releaseBlockedWords = block === null ? null : t(releaseBlockWords[block]);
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
      actions={<HeaderChips row={row} decidedHere={decidedHere} />}
    >
      <Stack>
        <DecisionTiles view={view} unitCount={row.unitCount} />
        <TestResultsCard view={view} failed={inspection.kind === 'failed'} />
        <ReceivingFindingsSection api={api} requestId={row.requestId} />
        {isDecidable ? null : <p role="status">{t(statusKey)}</p>}
        {isDecidable ? (
          <DecisionColumns
            api={api}
            row={row}
            canDecide={canDecide}
            choice={choice}
            onChoiceChange={setChoice}
            releaseBlockedWords={releaseBlockedWords}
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
  inspectionApi,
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
    <DispositionBody
      api={api}
      row={row}
      canDecide={canDecide}
      onDecided={onDecided}
      inspectionApi={inspectionApi}
    />
  );
}
