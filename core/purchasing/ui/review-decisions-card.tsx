import { useState, type ReactNode } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import { InlineAlert, PlanTableCard, quantityText, SectionCard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { rowName } from './receiving-line-cells';
import { rowKeyOf } from './receiving-lots';
import type { ReceivingSession } from './receiving-session';
import { ReviewApplyBar } from './review-apply-bar';
import { DecisionTable, decisionText, discrepancyName } from './review-decision-row-views';
import {
  decisionRows,
  decisionsFor,
  planBulkDecision,
  type DecisionRow,
  type DiscrepancyDecisionRow,
  type DiscrepancyDisposition,
} from './review-decision-rows';
import type { ReceivedPackagesView } from './use-received-packages';

type Translate = ReturnType<typeof useMessages>;

const ROW_LIST_SEPARATOR = ', ';

/** A decision the Apply bar gave, and the selected rows that may not take it. */
interface SkippedDecision {
  disposition: DiscrepancyDisposition;
  rows: readonly DiscrepancyDecisionRow[];
}

/** The decision the Apply bar gives the selected rows, and the rows it had to leave out. */
function useBulkDecision(session: ReceivingSession, rows: readonly DecisionRow[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [disposition, setDisposition] = useState<DiscrepancyDisposition>('claim');
  const [skipped, setSkipped] = useState<SkippedDecision | null>(null);
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    setSelected(next);
  };
  const apply = () => {
    const plan = planBulkDecision(rows, selected, disposition);
    for (const row of plan.apply) {
      session.setDisposition(rowKeyOf(row.line), row.index, disposition);
    }
    setSkipped(plan.skipped.length === 0 ? null : { disposition, rows: plan.skipped });
    setSelected(new Set());
  };
  return { selected, toggle, disposition, setDisposition, skipped, setSkipped, apply };
}

/** What each line posts to stock, as the server last saved it; it is never worked out here. */
function AcceptedQuantities(props: { draft: GoodsReceiptDetail; rows: ReceivingSession['lines'] }) {
  const t = useMessages();
  const { draft, rows } = props;
  // The page's row names the order line and its lot; the saved line only knows its place on the receipt.
  const nameOf = (saved: GoodsReceiptDetail['lines'][number]) =>
    rowName(
      rows.find(({ lineId }) => lineId === saved.lineId) ?? { ...saved, lotPosition: null },
      t,
    );
  return (
    <div>
      <div className="lq-field-hint">{t('purchasing.review.accepted.title')}</div>
      <ul>
        {draft.lines.map((line) => (
          <li key={line.lineId} className="lq-qty">
            {t('purchasing.review.accepted.line', {
              line: nameOf(line),
              quantity: quantityText(line.acceptedQuantity),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function skippedText({ disposition, rows }: SkippedDecision, t: Translate): string {
  return t('purchasing.review.apply.skipped', {
    decision: decisionText(disposition, t),
    rows: rows.map((row) => discrepancyName(row, t)).join(ROW_LIST_SEPARATOR),
  });
}

function CardBody(props: {
  session: ReceivingSession;
  draft: GoodsReceiptDetail;
  rows: readonly DecisionRow[];
  bulk: ReturnType<typeof useBulkDecision>;
  locked: boolean;
}): ReactNode {
  const t = useMessages();
  const { bulk } = props;
  return (
    <>
      {bulk.skipped === null ? null : (
        <InlineAlert
          tone="warning"
          title={skippedText(bulk.skipped, t)}
          onDismiss={() => bulk.setSkipped(null)}
        />
      )}
      <PlanTableCard label={t('purchasing.review.decisions.region')}>
        <DecisionTable
          rows={props.rows}
          session={props.session}
          locked={props.locked}
          selected={bulk.selected}
          onToggle={bulk.toggle}
        />
      </PlanTableCard>
      <AcceptedQuantities draft={props.draft} rows={props.session.lines} />
    </>
  );
}

export interface ReviewDecisionsCardProps {
  session: ReceivingSession;
  /** The draft as the server saved it: the accepted quantities and the flagged packages come from it. */
  draft: GoodsReceiptDetail;
  /** The packages read the review shares; weights beyond tolerance are rows. */
  packages: ReceivedPackagesView['state'];
}

/**
 * The review's decision table: each discrepancy to decide, each count to resolve, each finding.
 * The caller keys it by the saved draft's version, so a selection never outlives the save it was made on.
 */
export function ReviewDecisionsCard({ session, draft, packages }: ReviewDecisionsCardProps) {
  const t = useMessages();
  // Only the weight findings wait for the packages.
  const receivedPackages = packages.kind === 'ready' ? packages.packages.rows : [];
  const hasExpectedReceipt = draft.expectedReceiptId !== null;
  const rows = decisionRows({
    lines: session.lines,
    packages: receivedPackages,
    issues: draft.packageIssues,
    hasExpectedReceipt,
  });
  const bulk = useBulkDecision(session, rows);
  const locked = session.confirmedNumber !== null || session.busy;
  const title = t('purchasing.review.decisions.title');
  const failedAlert =
    packages.kind === 'failed' ? (
      <InlineAlert tone="error" title={t('purchasing.packages.failed')} />
    ) : null;
  if (rows.length === 0) {
    return (
      <SectionCard title={title}>
        {failedAlert}
        {packages.kind === 'ready' ? (
          <p role="status">{t('purchasing.review.decisions.none')}</p>
        ) : null}
      </SectionCard>
    );
  }
  const hasDiscrepancy = rows.some((row) => row.type === 'discrepancy');
  return (
    <SectionCard
      title={title}
      headerEnd={
        hasDiscrepancy ? (
          <ReviewApplyBar
            disposition={bulk.disposition}
            // A shortage may take every decision that any kind may. Apply skips the rows that may not.
            choices={decisionsFor({ kind: 'short', hasExpectedReceipt })}
            onDisposition={bulk.setDisposition}
            locked={locked}
            nothingSelected={bulk.selected.size === 0}
            onApply={bulk.apply}
          />
        ) : undefined
      }
    >
      {failedAlert}
      <CardBody session={session} draft={draft} rows={rows} bulk={bulk} locked={locked} />
    </SectionCard>
  );
}
