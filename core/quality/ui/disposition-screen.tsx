import { useCallback, useEffect, useState } from 'react';
import type { DispositionResult, InspectionUnitView, WorklistRow } from '@loomtiq/contracts';
import {
  ColumnPair,
  EmptyState,
  ErrorState,
  InlineAlert,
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
import { ReceiptDecisionActions } from './receipt-decision-actions';
import { receiptFailed } from './receipt-failed';
import {
  decisionStateKey,
  decisionSubtitle,
  isDecisionNeeded,
  type DecisionSubtitleText,
} from './decision-header-facts';
import { lotNames } from './lot-names';
import { useInspectMore, validFurtherUnits, type InspectMore } from './inspect-more';
import { useInspectionView, type InspectionReads, type InspectionView } from './inspection-view';
import { usePartialRelease, type PartialBlock } from './partial-release';
import type { QualityDecisionApi } from './quality-read-api';
import { ReceivingFindingsSection } from './receiving-findings';
import { RequestChips } from './request-chips';
import { RequestLotsCard } from './request-lots-card';
import { TestResultsCard } from './test-results-card';

export interface DispositionScreenProps {
  api: QualityDecisionApi;
  requestId: string;
  /** The user's `quality.disposition.save` right. */
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
  /** The inspection reads; without them the screen shows no results, as before inspections existed. */
  inspectionApi?: InspectionReads;
  /** The user's `quality.inspection.approve` right: only then can more units be asked for of a lot that failed. */
  canApprove?: boolean;
  /** Opens the request that a decision to inspect more made. */
  onFollowUp?: (requestId: string) => void;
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
  inspectMore: InspectMore;
  onFollowUp: DispositionScreenProps['onFollowUp'];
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
            furtherUnits={validFurtherUnits(formProps.inspectMore)}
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
function useChoice(block: ReleaseBlock | null, receiptBlocksRelease: boolean) {
  const [chosen, setChosen] = useState<DecidableChoice | null>(null);
  const releaseAllowed = !receiptBlocksRelease && block === null;
  const choice = chosen ?? (releaseAllowed ? 'release' : null);
  return [choice, setChosen] as const;
}

function partialBlockedMessage(
  row: WorklistRow,
  block: PartialBlock | null,
  t: ReturnType<typeof useMessages>,
): string | null {
  if (receiptFailed(row)) {
    return t('quality.disposition.release.blocked.receipt');
  }
  return block === null ? null : t(partialBlockWords[block]);
}

function releaseBlockedMessage(
  row: WorklistRow,
  block: ReleaseBlock | null,
  t: ReturnType<typeof useMessages>,
): string | null {
  if (receiptFailed(row)) {
    return t('quality.disposition.release.blocked.receipt');
  }
  if (block === null) {
    return null;
  }
  return t(releaseBlockWords[block]);
}

interface DispositionStackProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  view: InspectionView | null;
  inspection: ReturnType<typeof useInspectionView>;
  choice: DecidableChoice | null;
  onChoiceChange: (choice: DecidableChoice) => void;
  releaseBlockedWords: string | null;
  partialBlockedWords: string | null;
  rejectedStockKeys: readonly string[];
  onRejectToggle: (stockKeyId: string, isRejected: boolean) => void;
  inspectMore: InspectMore;
  onFollowUp: DispositionScreenProps['onFollowUp'];
  decidedHere: boolean;
  onDecided: (result: DispositionResult) => void;
  onReceiptChanged: () => void;
  refreshFailed: boolean;
}

function DispositionStack({
  view,
  inspection,
  partialBlockedWords,
  ...props
}: DispositionStackProps) {
  const t = useMessages();
  const units = view?.run.units ?? [];
  const isInspectionKnown = inspection.kind === 'ready' || inspection.kind === 'none';
  const isDecidable = isDecisionNeeded(props.row.state);
  return (
    <Stack>
      {props.refreshFailed ? (
        <InlineAlert tone="error" title={t('quality.receipt.refresh.error')} />
      ) : null}
      <ReceiptDecisionActions
        api={props.api}
        row={props.row}
        canDecide={props.canDecide}
        onChanged={props.onReceiptChanged}
      />
      <DecisionTiles view={view} unitCount={props.row.unitCount} />
      {props.row.lots === undefined ? null : (
        <RequestLotsCard lots={props.row.lots} units={isInspectionKnown ? units : null} />
      )}
      <TestResultsCard inspection={inspection} unitCount={props.row.unitCount} />
      <ReceivingFindingsSection api={props.api} requestId={props.row.requestId} />
      {isDecidable ? null : <p role="status">{t(undecidedWords(props.row))}</p>}
      {isDecidable ? (
        <DecisionColumns
          api={props.api}
          row={props.row}
          canDecide={props.canDecide}
          choice={props.choice}
          onChoiceChange={props.onChoiceChange}
          releaseBlockedWords={props.releaseBlockedWords}
          partialBlockedWords={partialBlockedWords}
          units={units}
          rejectedStockKeys={props.rejectedStockKeys}
          onRejectToggle={props.onRejectToggle}
          inspectMore={props.inspectMore}
          onFollowUp={props.onFollowUp}
          isDecidedHere={props.decidedHere}
          onDecided={props.onDecided}
        />
      ) : null}
    </Stack>
  );
}

type DispositionBodyProps = Omit<DispositionScreenProps, 'requestId'> & {
  row: WorklistRow;
  onReceiptChanged: () => void;
  refreshFailed: boolean;
};

function DispositionBody({
  row,
  onDecided,
  inspectionApi,
  canApprove = false,
  onFollowUp,
  ...stack
}: DispositionBodyProps) {
  const t = useMessages();
  const inspection = useInspectionView(inspectionApi, row.requestId);
  const view = inspection.kind === 'ready' ? inspection.view : null;
  const block = releaseBlock(view?.run ?? null);
  const releaseBlockedWords = releaseBlockedMessage(row, block, t);
  // A decision made here keeps the form's result words, so What this changes is hidden.
  const [decidedHere, setDecidedHere] = useState(false);
  const [choice, setChoice] = useChoice(block, receiptFailed(row));
  const partial = usePartialRelease(view?.run ?? null);
  const inspectMore = useInspectMore(view?.run ?? null, canApprove);
  return (
    <PageFrame
      crumbs={[...dispositionCrumbs, { label: row.number }]}
      titleKey={
        row.lots === undefined ? 'quality.disposition.heading' : 'quality.disposition.headingOfLots'
      }
      titleVars={{ lot: lotNames(row) }}
      subtitle={decisionSubtitle(row, subtitleText(t))}
      actions={<HeaderChips row={row} decidedHere={decidedHere} />}
    >
      <DispositionStack
        {...stack}
        row={row}
        view={view}
        inspection={inspection}
        choice={choice}
        onChoiceChange={setChoice}
        releaseBlockedWords={releaseBlockedWords}
        partialBlockedWords={partialBlockedMessage(row, partial.block, t)}
        rejectedStockKeys={partial.rejectedStockKeys}
        onRejectToggle={partial.toggleReject}
        inspectMore={inspectMore}
        onFollowUp={onFollowUp}
        decidedHere={decidedHere}
        onDecided={(result) => {
          setDecidedHere(true);
          onDecided(result);
        }}
      />
    </PageFrame>
  );
}

function RefreshedDispositionBody({
  api,
  requestId,
  initialRow,
  ...screen
}: DispositionScreenProps & { initialRow: WorklistRow }) {
  const [row, setRow] = useState(initialRow);
  const [refreshFailed, setRefreshFailed] = useState(false);
  useEffect(() => {
    setRow(initialRow);
  }, [initialRow]);
  const refreshRow = useCallback(() => {
    void api.request(requestId).then(
      (next) => {
        if (next === null) {
          setRefreshFailed(true);
          return;
        }
        setRow(next);
        setRefreshFailed(false);
      },
      () => {
        setRefreshFailed(true);
      },
    );
  }, [api, requestId]);
  return (
    <DispositionBody
      {...screen}
      api={api}
      row={row}
      onReceiptChanged={refreshRow}
      refreshFailed={refreshFailed}
    />
  );
}

/** One inspection request and the decision on it: release the lot, reject it with a reason, or inspect more of it first. */
export function DispositionScreen(props: DispositionScreenProps) {
  const { api, requestId } = props;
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
  return <RefreshedDispositionBody {...props} initialRow={row} />;
}
