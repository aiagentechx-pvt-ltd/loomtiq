import { keepOpenDisposition, unpostedDiscrepancyKinds, type Quantity } from '@loomtiq/contracts';
import { Button, Checkbox, quantityText, Select, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { differenceText, signed } from './package-weight-row';
import { rowName } from './receiving-line-cells';
import { rowKeyOf } from './receiving-lots';
import type { ReceivingSession } from './receiving-session';
import type {
  DecisionRow,
  DiscrepancyDecisionRow,
  DiscrepancyDisposition,
  PackageIssueRow,
  UnresolvedCountRow,
  WeightFindingRow,
} from './review-decision-rows';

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

const decisionWords = new Map<string, MessageKey>([
  ['claim', 'purchasing.review.decision.claim'],
  ['accept', 'purchasing.review.decision.accept'],
  ['inspect', 'purchasing.review.decision.inspect'],
  ['return', 'purchasing.review.decision.return'],
  [keepOpenDisposition, 'purchasing.receiving.disposition.keep_open'],
]);

const kindWords = {
  short: 'purchasing.receiving.kind.short',
  excess: 'purchasing.receiving.kind.excess',
  damaged: 'purchasing.receiving.kind.damaged',
  wrong_item: 'purchasing.receiving.kind.wrong_item',
} as const satisfies Record<DiscrepancyDecisionRow['issue'], MessageKey>;

/** The variance with its sign, grouped like every other quantity; the digits stay exact. */
function varianceText(variance: Quantity): string {
  const isNegative = variance.value.startsWith('-');
  const magnitude = isNegative ? variance.value.slice(1) : variance.value;
  const withSign = signed(variance.value);
  const sign = withSign.slice(0, withSign.length - magnitude.length);
  return `${sign}${quantityText({ value: magnitude, unit: variance.unit })}`;
}

export function decisionOptions<Decision extends DiscrepancyDisposition>(
  choices: readonly Decision[],
  t: Translate,
) {
  return choices.map((value) => ({ value, label: decisionText(value, t) }));
}

export function decisionText(disposition: DiscrepancyDisposition, t: Translate): string {
  const word = decisionWords.get(disposition);
  return word === undefined ? disposition : t(word);
}

/**
 * What names a discrepancy row to a screen reader. It starts with the receiving table's line name,
 * so two lines of one item differ, and ends with the kind and its place among the line's discrepancies.
 */
export function discrepancyName(row: DiscrepancyDecisionRow, t: Translate): string {
  return t('purchasing.review.decisions.rowName', {
    line: rowName(row.line, t),
    issue: t(kindWords[row.issue]),
    number: row.index + 1,
  });
}

function ItemCell({ line }: { line: DecisionLine }) {
  const t = useMessages();
  return (
    <td>
      <strong>{line.item.name}</strong>
      <div className="lq-qty">{line.item.code}</div>
      {line.variantLabel === null ? null : <div>{line.variantLabel}</div>}
      {line.lotPosition === null ? null : (
        <div>{t('purchasing.receiving.lotPosition', { position: line.lotPosition })}</div>
      )}
    </td>
  );
}

function EvidenceText({ photoCount, note }: { photoCount: number; note: string | null }) {
  const t = useMessages();
  if (photoCount > 0) return t('purchasing.receiving.photos.count', { count: photoCount });
  return textOrDash(note);
}

type DecisionLine = DiscrepancyDecisionRow['line'];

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
      <ItemCell line={row.line} />
      <td>
        <StatusChip tone={unposted ? 'error' : 'warning'} dot>
          {t(kindWords[row.issue])}
        </StatusChip>
      </td>
      <td className="lq-qty">{quantityText(row.supplier)}</td>
      <td className="lq-qty">{quantityText(row.actual)}</td>
      <td className="lq-qty">{varianceText(row.variance)}</td>
      <td>
        <EvidenceText photoCount={row.photoCount} note={row.note} />
      </td>
      <td>
        <Select
          aria-label={t('purchasing.review.decisions.decisionFor', { name })}
          value={row.disposition}
          options={decisionOptions(row.choices, t)}
          disabled={props.locked}
          onChange={(disposition) =>
            session.setDisposition(rowKeyOf(row.line), row.index, disposition)
          }
        />
      </td>
    </tr>
  );
}

/** A difference that is not recorded in full: the way to resolve it is the Add discrepancy dialog. */
function CountRowView(props: RowProps & { row: UnresolvedCountRow }) {
  const t = useMessages();
  const { row, session } = props;
  // The difference is the whole order line's, so no lot is named.
  const orderLine = { ...row.line, lotPosition: null };
  // One order line can have both a short and an excess row, so the button names the issue too.
  const issue = t(
    row.direction === 'short'
      ? 'purchasing.review.issue.countShort'
      : 'purchasing.review.issue.countExcess',
  );
  const addDiscrepancy = () => {
    session.setDiscrepancyRowKey(rowKeyOf(row.line));
    session.closeReview();
  };
  return (
    <tr>
      <td />
      <ItemCell line={orderLine} />
      <td>
        <StatusChip tone="warning" dot>
          {issue}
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
          aria-label={t('purchasing.review.decisions.addFor', {
            line: rowName(orderLine, t),
            issue,
          })}
          onClick={addDiscrepancy}
        >
          {t('purchasing.receiving.addDiscrepancy')}
        </Button>
      </td>
    </tr>
  );
}

function PackageCell({ label, code }: { label: string; code: string }) {
  return (
    <td>
      <strong>{label}</strong>
      <div className="lq-qty">{code}</div>
    </td>
  );
}

function NoDecisionCell() {
  const t = useMessages();
  return (
    <td>
      {t('purchasing.review.decisions.noDecision')}
      <div className="lq-field-hint">{t('purchasing.review.decisions.noDecisionCaption')}</div>
    </td>
  );
}

/** A weight beyond tolerance is a finding: it says what was weighed and changes nothing posted. */
function WeightRowView({ row }: { row: WeightFindingRow }) {
  const t = useMessages();
  const { weighing, declaredGrossWeight } = row.package;
  return (
    <tr>
      <td />
      <PackageCell label={row.package.label} code={row.package.packageCode} />
      <td>
        <StatusChip tone="warning" dot>
          {t('purchasing.review.issue.weight')}
        </StatusChip>
      </td>
      <td className="lq-qty">{quantityText(declaredGrossWeight)}</td>
      <td className="lq-qty">{quantityText(weighing?.grossWeight ?? null)}</td>
      <td className="lq-qty">{weighing === null ? textOrDash(null) : differenceText(weighing)}</td>
      <td>{textOrDash(weighing?.reason?.label)}</td>
      <NoDecisionCell />
    </tr>
  );
}

/** An issue flagged on a package has no quantity to compare, and changes nothing posted. */
function PackageIssueRowView({ row }: { row: PackageIssueRow }) {
  const t = useMessages();
  const { issue } = row;
  return (
    <tr>
      <td />
      <PackageCell label={issue.packageLabel} code={issue.packageCode} />
      <td>
        <StatusChip tone="warning" dot>
          {t('purchasing.review.issue.flagged', { reason: issue.reason.label })}
        </StatusChip>
      </td>
      <td className="lq-qty">{textOrDash(null)}</td>
      <td className="lq-qty">{textOrDash(null)}</td>
      <td className="lq-qty">{textOrDash(null)}</td>
      <td>
        <EvidenceText photoCount={issue.photoFileIds.length} note={null} />
      </td>
      <NoDecisionCell />
    </tr>
  );
}

export function DecisionTable(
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
          if (row.type === 'packageIssue') return <PackageIssueRowView key={row.key} row={row} />;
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
