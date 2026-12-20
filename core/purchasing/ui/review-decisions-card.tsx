import { useState, type ReactNode } from 'react';
import {
  unpostedDiscrepancyKinds,
  type GoodsReceiptDetail,
  type Quantity,
} from '@loomtiq/contracts';
import {
  Button,
  Checkbox,
  InlineAlert,
  PlanTableCard,
  quantityText,
  SectionCard,
  Select,
  StatusChip,
  textOrDash,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { differenceText, signed } from './package-weight-row';
import type { ReceivingSession } from './receiving-session';
import {
  decisionRows,
  allDecisions,
  planBulkDecision,
  type DecisionRow,
  type DiscrepancyDecisionRow,
  type DiscrepancyDisposition,
  type UnresolvedCountRow,
  type WeightFindingRow,
} from './review-decision-rows';
import type { ReceivedPackagesView } from './use-received-packages';

type Translate = ReturnType<typeof useMessages>;

const columns = [
  { word: 'purchasing.review.decisions.column.select', numeric: false },
  { word: 'purchasing.review.decisions.column.item', numeric: false },
  { word: 'purchasing.review.decisions.column.issue', numeric: false },
  { word: 'purchasing.review.decisions.column.supplier', numeric: true },
  { word: 'purchasing.review.decisions.column.actual', numeric: true },
  { word: 'purchasing.review.decisions.column.variance', numeric: true },
  { word: 'purchasing.review.decisions.column.evidence', numeric: false },
  { word: 'purchasing.review.decisions.column.decision', numeric: false },
] as const satisfies readonly { word: MessageKey; numeric: boolean }[];

const decisionWords = {
  claim: 'purchasing.review.decision.claim',
  accept: 'purchasing.review.decision.accept',
  inspect: 'purchasing.review.decision.inspect',
  return: 'purchasing.review.decision.return',
} as const satisfies Record<DiscrepancyDisposition, MessageKey>;

const kindWords = {
  short: 'purchasing.receiving.kind.short',
  excess: 'purchasing.receiving.kind.excess',
  damaged: 'purchasing.receiving.kind.damaged',
  wrong_item: 'purchasing.receiving.kind.wrong_item',
} as const satisfies Record<DiscrepancyDecisionRow['issue'], MessageKey>;

const ROW_LIST_SEPARATOR = ', ';

function varianceText(variance: Quantity): string {
  return `${signed(variance.value)} ${unitSymbol(variance.unit)}`;
}

function decisionOptions(choices: readonly DiscrepancyDisposition[], t: Translate) {
  return choices.map((value) => ({ value, label: t(decisionWords[value]) }));
}

/** What names a discrepancy row to a screen reader, unique among the table's rows. */
function discrepancyName(row: DiscrepancyDecisionRow, t: Translate): string {
  return t('purchasing.review.decisions.rowName', {
    code: row.line.item.code,
    issue: t(kindWords[row.issue]),
    number: row.index + 1,
  });
}

function ItemCell({ name, code }: { name: string; code: string }) {
  return (
    <td>
      <strong>{name}</strong>
      <div className="lq-qty">{code}</div>
    </td>
  );
}

function EvidenceText({ row }: { row: DiscrepancyDecisionRow }) {
  const t = useMessages();
  if (row.photoCount > 0) return t('purchasing.receiving.photos.count', { count: row.photoCount });
  return textOrDash(row.note);
}

interface RowProps {
  session: ReceivingSession;
  locked: boolean;
}

function DiscrepancyRowView(
  props: RowProps & { row: DiscrepancyDecisionRow; selected: boolean; onToggle: () => void },
) {
  const t = useMessages();
  const { row, session } = props;
  const name = discrepancyName(row, t);
  const unposted = unpostedDiscrepancyKinds.some((kind) => kind === row.issue);
  return (
    <tr>
      <td>
        <Checkbox
          aria-label={t('purchasing.review.decisions.select', { name })}
          checked={props.selected}
          disabled={props.locked}
          onChange={props.onToggle}
        />
      </td>
      <ItemCell name={row.line.item.name} code={row.line.item.code} />
      <td>
        <StatusChip tone={unposted ? 'error' : 'warning'} dot>
          {t(kindWords[row.issue])}
        </StatusChip>
      </td>
      <td className="lq-qty">{quantityText(row.supplier)}</td>
      <td className="lq-qty">{quantityText(row.actual)}</td>
      <td className="lq-qty">{varianceText(row.variance)}</td>
      <td>
        <EvidenceText row={row} />
      </td>
      <td>
        <Select
          aria-label={t('purchasing.review.decisions.decisionFor', { name })}
          value={row.disposition}
          options={decisionOptions(row.choices, t)}
          disabled={props.locked}
          onChange={(disposition) =>
            session.setDisposition(row.line.purchaseOrderLineId, row.index, disposition)
          }
        />
      </td>
    </tr>
  );
}

/** A count that differs with nothing recorded: the way to resolve it is the Add discrepancy dialog. */
function CountRowView(props: RowProps & { row: UnresolvedCountRow }) {
  const t = useMessages();
  const { row, session } = props;
  const issueWord =
    row.direction === 'short'
      ? 'purchasing.review.issue.countShort'
      : 'purchasing.review.issue.countExcess';
  const addDiscrepancy = () => {
    session.setDiscrepancyLineId(row.line.purchaseOrderLineId);
    session.closeReview();
  };
  return (
    <tr>
      <td />
      <ItemCell name={row.line.item.name} code={row.line.item.code} />
      <td>
        <StatusChip tone="warning" dot>
          {t(issueWord)}
        </StatusChip>
      </td>
      <td className="lq-qty">{quantityText(row.supplier)}</td>
      <td className="lq-qty">{quantityText(row.actual)}</td>
      <td className="lq-qty">{varianceText(row.variance)}</td>
      <td>{textOrDash(null)}</td>
      <td>
        <Button
          size="small"
          disabled={props.locked}
          aria-label={t('purchasing.review.decisions.addFor', { code: row.line.item.code })}
          onClick={addDiscrepancy}
        >
          {t('purchasing.receiving.addDiscrepancy')}
        </Button>
      </td>
    </tr>
  );
}

/** A weight beyond tolerance is a finding: it says what was weighed and changes nothing posted. */
function WeightRowView({ row }: { row: WeightFindingRow }) {
  const t = useMessages();
  const { weighing, declaredGrossWeight } = row.package;
  return (
    <tr>
      <td />
      <td>
        <strong>{row.package.label}</strong>
        <div className="lq-qty">{row.package.packageCode}</div>
      </td>
      <td>
        <StatusChip tone="warning" dot>
          {t('purchasing.review.issue.weight')}
        </StatusChip>
      </td>
      <td className="lq-qty">{quantityText(declaredGrossWeight)}</td>
      <td className="lq-qty">{quantityText(weighing?.grossWeight ?? null)}</td>
      <td className="lq-qty">{weighing === null ? textOrDash(null) : differenceText(weighing)}</td>
      <td>{textOrDash(weighing?.reason?.label)}</td>
      <td>
        {t('purchasing.review.decisions.noDecision')}
        <div className="lq-field-hint">{t('purchasing.review.decisions.noDecisionCaption')}</div>
      </td>
    </tr>
  );
}

function DecisionTable(
  props: RowProps & {
    rows: readonly DecisionRow[];
    selected: ReadonlySet<string>;
    onToggle: (key: string) => void;
  },
) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.review.decisions.table')}>
      <thead>
        <tr>
          {columns.map(({ word, numeric }) => (
            <th key={word} scope="col" className={numeric ? 'lq-qty' : undefined}>
              {t(word)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => {
          if (row.type === 'weight') return <WeightRowView key={row.key} row={row} />;
          if (row.type === 'count')
            return (
              <CountRowView key={row.key} row={row} session={props.session} locked={props.locked} />
            );
          return (
            <DiscrepancyRowView
              key={row.key}
              row={row}
              session={props.session}
              locked={props.locked}
              selected={props.selected.has(row.key)}
              onToggle={() => props.onToggle(row.key)}
            />
          );
        })}
      </tbody>
    </table>
  );
}

/** The decision the Apply bar gives the selected rows, and the rows it had to leave out. */
function useBulkDecision(session: ReceivingSession, rows: readonly DecisionRow[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [disposition, setDisposition] = useState<DiscrepancyDisposition>('claim');
  const [skipped, setSkipped] = useState<DiscrepancyDecisionRow[]>([]);
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    setSelected(next);
  };
  const apply = () => {
    const plan = planBulkDecision(rows, selected, disposition);
    for (const row of plan.apply) {
      session.setDisposition(row.line.purchaseOrderLineId, row.index, disposition);
    }
    setSkipped(plan.skipped);
    setSelected(new Set());
  };
  return { selected, toggle, disposition, setDisposition, skipped, setSkipped, apply };
}

function ApplyBar(props: {
  disposition: DiscrepancyDisposition;
  onDisposition: (disposition: DiscrepancyDisposition) => void;
  disabled: boolean;
  onApply: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-row-actions">
      <span>{t('purchasing.review.apply.label')}</span>
      <Select
        aria-label={t('purchasing.review.apply.bulk')}
        value={props.disposition}
        options={decisionOptions(allDecisions, t)}
        width="compact"
        onChange={props.onDisposition}
      />
      <Button size="small" disabled={props.disabled} onClick={props.onApply}>
        {t('purchasing.review.apply.button')}
      </Button>
    </div>
  );
}

/** What each line posts to stock, as the server last saved it; it is never worked out here. */
function AcceptedQuantities({ draft }: { draft: GoodsReceiptDetail }) {
  const t = useMessages();
  return (
    <div>
      <div className="lq-field-hint">{t('purchasing.review.accepted.title')}</div>
      <ul>
        {draft.lines.map((line) => (
          <li key={line.lineId} className="lq-qty">
            {t('purchasing.review.accepted.line', {
              item: line.item.code,
              quantity: quantityText(line.acceptedQuantity),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function skippedNames(skipped: readonly DiscrepancyDecisionRow[], t: Translate): string {
  return skipped.map((row) => discrepancyName(row, t)).join(ROW_LIST_SEPARATOR);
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
      {bulk.skipped.length === 0 ? null : (
        <InlineAlert
          tone="warning"
          title={t('purchasing.review.apply.skipped', { rows: skippedNames(bulk.skipped, t) })}
          onDismiss={() => bulk.setSkipped([])}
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
      <AcceptedQuantities draft={props.draft} />
    </>
  );
}

export interface ReviewDecisionsCardProps {
  session: ReceivingSession;
  /** The draft as the server saved it: the accepted quantities come from it. */
  draft: GoodsReceiptDetail;
  /** The packages read the review shares; weights beyond tolerance are rows. */
  packages: ReceivedPackagesView['state'];
}

/** The review's decision table: each discrepancy to decide, each count to resolve, each weight finding. */
export function ReviewDecisionsCard({ session, draft, packages }: ReviewDecisionsCardProps) {
  const t = useMessages();
  const rows = decisionRows(session.lines, packages.kind === 'ready' ? packages.packages.rows : []);
  const bulk = useBulkDecision(session, rows);
  const locked = session.confirmedNumber !== null || session.busy;
  const title = t('purchasing.review.decisions.title');
  if (packages.kind === 'loading') return <SectionCard title={title} />;
  if (packages.kind === 'failed') {
    return (
      <SectionCard title={title}>
        <InlineAlert tone="error" title={t('purchasing.packages.failed')} />
      </SectionCard>
    );
  }
  if (rows.length === 0) {
    return (
      <SectionCard title={title}>
        <p role="status">{t('purchasing.review.decisions.none')}</p>
      </SectionCard>
    );
  }
  const hasDiscrepancy = rows.some((row) => row.type === 'discrepancy');
  return (
    <SectionCard
      title={title}
      headerEnd={
        hasDiscrepancy ? (
          <ApplyBar
            disposition={bulk.disposition}
            onDisposition={bulk.setDisposition}
            disabled={locked || bulk.selected.size === 0}
            onApply={bulk.apply}
          />
        ) : undefined
      }
    >
      <CardBody session={session} draft={draft} rows={rows} bulk={bulk} locked={locked} />
    </SectionCard>
  );
}
