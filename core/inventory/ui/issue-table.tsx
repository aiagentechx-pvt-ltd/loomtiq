import type { ReservationRow } from '@loomtiq/contracts';
import { Checkbox, Input, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { QuantityProblem, RefusedLine } from './use-issue-request';

export interface IssueTableProps {
  rows: readonly ReservationRow[];
  /** Null hides the pick and quantity boxes: the user may look but not issue. */
  picked: ReadonlySet<string> | null;
  quantityOf: (row: ReservationRow) => string;
  problemOf: (row: ReservationRow) => QuantityProblem | null;
  /** The line the server refused, with its words; null when no line was named. */
  refusedLine: RefusedLine | null;
  /** The picks and quantities cannot change while a send runs or its result is not known. */
  isLocked: boolean;
  onToggle: (reservationId: string) => void;
  onQuantity: (reservationId: string, text: string) => void;
}

function ProblemText({ row, problem }: { row: ReservationRow; problem: QuantityProblem }) {
  const t = useMessages();
  return (
    <p className="lq-field-error" role="alert">
      {problem === 'not_a_number'
        ? t('inventory.issue.error.notNumber')
        : t('inventory.issue.error.tooMuch', { quantity: quantityText(row.reserved) })}
    </p>
  );
}

function IssueRow({
  row,
  picked,
  quantityOf,
  problemOf,
  refusedLine,
  isLocked,
  onToggle,
  onQuantity,
}: Omit<IssueTableProps, 'rows'> & { row: ReservationRow }) {
  const t = useMessages();
  const place = { item: row.item.code, location: row.location.code };
  const problem = problemOf(row);
  return (
    <tr>
      {picked === null ? null : (
        <td>
          <Checkbox
            aria-label={t('inventory.issue.select', place)}
            checked={picked.has(row.reservationId)}
            disabled={isLocked}
            onChange={() => {
              onToggle(row.reservationId);
            }}
          />
        </td>
      )}
      <td>
        {row.item.code} {row.item.name}
      </td>
      <td>{row.location.code}</td>
      <td className="lq-qty">{quantityText(row.reserved)}</td>
      {picked === null ? null : (
        <td className="lq-qty">
          <Input
            aria-label={t('inventory.issue.quantity', place)}
            value={quantityOf(row)}
            disabled={isLocked}
            onChange={(text) => {
              onQuantity(row.reservationId, text);
            }}
          />
          {problem === null ? null : <ProblemText row={row} problem={problem} />}
          {refusedLine?.reservationId === row.reservationId ? (
            <p className="lq-field-error" role="alert">
              {refusedLine.words}
            </p>
          ) : null}
        </td>
      )}
    </tr>
  );
}

export function IssueTable({ rows, ...choices }: IssueTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.issue.table')}>
      <thead>
        <tr>
          {choices.picked === null ? null : <th scope="col">{t('inventory.issue.column.pick')}</th>}
          <th scope="col">{t('inventory.column.item')}</th>
          <th scope="col">{t('inventory.column.location')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.issue.column.held')}
          </th>
          {choices.picked === null ? null : (
            <th scope="col" className="lq-qty">
              {t('inventory.issue.column.quantity')}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <IssueRow key={row.reservationId} row={row} {...choices} />
        ))}
      </tbody>
    </table>
  );
}
