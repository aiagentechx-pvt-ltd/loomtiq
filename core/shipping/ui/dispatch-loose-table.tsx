import { useId } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import { Input, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ExpiryCell, pickNoteKey } from './expiry-cell';
import type { PickFactsById } from './pick-order';
import { stockKey, type QuantityProblem } from './use-create-dispatch';

export interface DispatchLooseTableProps {
  /** In the order to show them. */
  rows: readonly StockLine[];
  /** What the pick order says of a row, by its stock key id. With none, the table has no expiry column. */
  pickFacts: PickFactsById;
  typedOf: (row: StockLine) => string;
  problemOf: (row: StockLine) => QuantityProblem | null;
  /** The server's words for a refused line, by `stockKey`. */
  refused: Readonly<Record<string, string>>;
  isLocked: boolean;
  onTake: (stockKeyId: string, text: string) => void;
}

function LooseRow({ row, ...choices }: Omit<DispatchLooseTableProps, 'rows'> & { row: StockLine }) {
  const t = useMessages();
  const available = row.availableToPromise;
  const problem = choices.problemOf(row);
  const facts = choices.pickFacts.get(row.stockKeyId);
  const isShortLife = facts?.belowMinimumLife ?? false;
  const isPicked = choices.typedOf(row) !== '';
  const noteId = useId();
  const refusedWords = choices.refused[stockKey(row.stockKeyId)];
  return (
    <tr>
      <td>
        {row.item.code} {row.item.name}
        {row.variant === null ? null : ` ${row.variant.label}`}
      </td>
      {choices.pickFacts.size === 0 ? null : (
        <td>
          <ExpiryCell facts={facts} isPicked={isPicked} noteId={noteId} />
        </td>
      )}
      <td className="lq-qty">{quantityText(available)}</td>
      <td className="lq-qty">
        <Input
          aria-label={
            facts?.lotCode
              ? t('shipping.form.loose.lotQuantity', { item: row.item.code, lot: facts.lotCode })
              : t('shipping.form.loose.quantity', { item: row.item.code })
          }
          aria-describedby={pickNoteKey(facts, isPicked) === null ? undefined : noteId}
          value={choices.typedOf(row)}
          disabled={choices.isLocked || isShortLife}
          onChange={(text) => {
            choices.onTake(row.stockKeyId, text);
          }}
        />
        {problem === null ? null : (
          <p className="lq-field-error" role="alert">
            {problem === 'not_a_number'
              ? t('shipping.form.error.notNumber')
              : t('shipping.form.error.tooMuch', { quantity: quantityText(available) })}
          </p>
        )}
        {refusedWords === undefined ? null : (
          <p className="lq-field-error" role="alert">
            {refusedWords}
          </p>
        )}
      </td>
    </tr>
  );
}

/** The loose stock of the place: a box on each row for the quantity to take. */
export function DispatchLooseTable({ rows, ...choices }: DispatchLooseTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('shipping.form.loose.table')}>
      <thead>
        <tr>
          <th scope="col">{t('shipping.form.column.item')}</th>
          {choices.pickFacts.size === 0 ? null : (
            <th scope="col">{t('shipping.form.column.expiry')}</th>
          )}
          <th scope="col" className="lq-qty">
            {t('shipping.form.column.available')}
          </th>
          <th scope="col" className="lq-qty">
            {t('shipping.form.column.take')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <LooseRow key={row.stockKeyId} row={row} {...choices} />
        ))}
      </tbody>
    </table>
  );
}
