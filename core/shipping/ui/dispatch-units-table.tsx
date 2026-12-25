import type { HandlingUnitView } from '@loomtiq/contracts';
import { Button, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ExpiryCell } from './expiry-cell';
import type { PickFacts } from './pick-order';
import { sumQuantities, unitKey } from './use-create-dispatch';
import { heldLinesOf } from './use-scanned-units';

export interface DispatchUnitsTableProps {
  units: readonly HandlingUnitView[];
  /** What the pick order says of a unit, by its id. With none, the table has no expiry column. */
  picks: Readonly<Record<string, PickFacts>>;
  /** The server's words for a refused unit, by `unitKey`. */
  refused: Readonly<Record<string, string>>;
  isLocked: boolean;
  onRemove: (unitId: string) => void;
}

function UnitRow({
  unit,
  hasExpiry,
  pick,
  refusedWords,
  isLocked,
  onRemove,
}: {
  unit: HandlingUnitView;
  hasExpiry: boolean;
  pick: PickFacts | undefined;
  refusedWords: string | undefined;
  isLocked: boolean;
  onRemove: DispatchUnitsTableProps['onRemove'];
}) {
  const t = useMessages();
  const heldLines = heldLinesOf(unit);
  const items = [...new Set(heldLines.map((line) => line.item.code))];
  const pieces = sumQuantities(heldLines.map((line) => line.onHand));
  return (
    <tr>
      <td>
        {unit.code}
        {refusedWords === undefined ? null : (
          <p className="lq-field-error" role="alert">
            {refusedWords}
          </p>
        )}
      </td>
      <td>{items.join(', ')}</td>
      <td className="lq-qty">{pieces.map(quantityText).join(', ')}</td>
      <td>{unit.location?.code ?? '—'}</td>
      {hasExpiry ? (
        <td>
          <ExpiryCell facts={pick} isPicked />
        </td>
      ) : null}
      <td>
        <Button
          disabled={isLocked}
          aria-label={t('shipping.form.unit.removeLabel', { code: unit.code })}
          onClick={() => {
            onRemove(unit.id);
          }}
        >
          {t('shipping.form.unit.remove')}
        </Button>
      </td>
    </tr>
  );
}

/** The units on the dispatch: each goes whole, with everything it holds. */
export function DispatchUnitsTable({
  units,
  picks,
  refused,
  isLocked,
  onRemove,
}: DispatchUnitsTableProps) {
  const t = useMessages();
  const hasExpiry = units.some(({ id }) => picks[id] !== undefined);
  const totalPieces = sumQuantities(units.flatMap(heldLinesOf).map((line) => line.onHand));
  return (
    <table className="lq-plan-table" aria-label={t('shipping.form.unit.table')}>
      <thead>
        <tr>
          <th scope="col">{t('shipping.form.column.unit')}</th>
          <th scope="col">{t('shipping.form.column.items')}</th>
          <th scope="col" className="lq-qty">
            {t('shipping.form.column.pieces')}
          </th>
          <th scope="col">{t('shipping.form.column.place')}</th>
          {hasExpiry ? <th scope="col">{t('shipping.form.column.expiry')}</th> : null}
          <th scope="col">
            <span className="lq-sr-only">{t('shipping.form.unit.remove')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {units.map((unit) => (
          <UnitRow
            key={unit.id}
            unit={unit}
            hasExpiry={hasExpiry}
            pick={picks[unit.id]}
            refusedWords={refused[unitKey(unit.id)]}
            isLocked={isLocked}
            onRemove={onRemove}
          />
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{t('shipping.form.unit.total', { count: units.length })}</th>
          <td />
          <td className="lq-qty">{totalPieces.map(quantityText).join(', ')}</td>
          <td />
          {hasExpiry ? <td /> : null}
          <td />
        </tr>
      </tfoot>
    </table>
  );
}
