import { useCallback, useState } from 'react';
import type { DispositionResult, InspectionUnitView, WorklistRow } from '@loomtiq/contracts';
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
import { usePartialRelease, type PartialBlock } from './partial-release';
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

const partialBlockWords = {
  no_results: 'quality.disposition.option.partial.reason',
  unit_without_key: 'quality.disposition.partial.blocked.unitKey',
} as const satisfies Record<PartialBlock, MessageKey>;

const dispositionCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
  { labelKey: 'nav.quality.disposition' },
];

interface DecisionColumnsProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  choice: DecidableChoice | null;
  onChoiceChange: (choice: DecidableChoice) => void;
  /** Why Release is turned off, or null. */
  releaseBlockedWords: string | null;
  /** Why Partial release is turned off, or null. */
  partialBlockedWords: string | null;
  units: readonly InspectionUnitView[];
  rejectedStockKeys: readonly string[];
  onRejectToggle: (stockKeyId: string, isRejected: boolean) => void;
  isDecidedHere: boolean;
  onDecided: (result: DispositionResult) => void;
}

/** The Disposition card beside What this changes. The pair stays mounted so a decision made here keeps its message. */
function DecisionColumns({ isDecidedHere, canDecide, ...formProps }: DecisionColumnsProps) {
  const { row, choice, rejectedStockKeys: rejected, units } = formProps;
  return (
    <ColumnPair
      first={canDecide ? <DecisionForm {...formProps} /> : null}
      second={
        isDecidedHere ? null : (
          <DecisionEffect
            row={row}
            choice={choice}
            rejectedCount={rejected.length}
            unitTotal={Math.max(row.unitCount ?? units.length, rejected.length)}
          />
        )
      }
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

/** Why there is nothing to decide: the material has not arrived, or the request is already decided. */
function undecidedWords(row: WorklistRow): MessageKey {
  return row.state === 'requested'
    ? 'quality.disposition.waitingForMaterial'
    : 'quality.disposition.alreadyDecided';
}

/** What is chosen: the inspector's pick, else Release while the result allows it. A blocked choice is never picked for them. */
function useChoice(block: ReleaseBlock | null) {
  const [chosen, setChosen] = useState<DecidableChoice | null>(null);
  const choice = chosen ?? (block === null ? 'release' : null);
  return [choice, setChosen] as const;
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
  const [choice, setChoice] = useChoice(block);
  const partial = usePartialRelease(view?.run ?? null);
  const isDecidable = isDecisionNeeded(row.state);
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
        <TestResultsCard inspection={inspection} unitCount={row.unitCount} />
        <ReceivingFindingsSection api={api} requestId={row.requestId} />
        {isDecidable ? null : <p role="status">{t(undecidedWords(row))}</p>}
        {isDecidable ? (
          <DecisionColumns
            api={api}
            row={row}
            canDecide={canDecide}
            choice={choice}
            onChoiceChange={setChoice}
            releaseBlockedWords={releaseBlockedWords}
            partialBlockedWords={
              partial.block === null ? null : t(partialBlockWords[partial.block])
            }
            units={view?.run.units ?? []}
            rejectedStockKeys={partial.rejectedStockKeys}
            onRejectToggle={partial.toggleReject}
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
