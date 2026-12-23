import type { DispatchSheet } from '@loomtiq/contracts';
import {
  FactList,
  formatPlainDate,
  InlineAlert,
  PrintDocument,
  quantityText,
  textOrDash,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { sumQuantities } from './use-create-dispatch';

type SheetLine = DispatchSheet['lines'][number];

interface LineGroup {
  /** Null for stock taken loose. */
  unitCode: string | null;
  lines: SheetLine[];
}

/** The lines under the unit the clerk named, in the order first met; loose stock last. */
function groupByUnit(lines: readonly SheetLine[]): LineGroup[] {
  const groups = new Map<string | null, LineGroup>();
  for (const line of lines) {
    const unitCode = line.namedUnit?.code ?? null;
    const group = groups.get(unitCode) ?? { unitCode, lines: [] };
    group.lines.push(line);
    groups.set(unitCode, group);
  }
  return [...groups.values()].sort(
    (left, right) => Number(left.unitCode === null) - Number(right.unitCode === null),
  );
}

/** "Shipped at …" once the dispatch has gone through the gate. Shared by the three documents. */
export function ShippedAt({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  const clock = useBranchClock();
  if (sheet.shipped === null) {
    return null;
  }
  return <p>{t('shipping.sheet.shippedAt', { at: clock.formatDateTime(sheet.shipped.at) })}</p>;
}

/** A clear band at the top of each document of a cancelled dispatch, so a printed copy cannot pass as valid. */
export function CancelledBand({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  if (sheet.status !== 'cancelled') {
    return null;
  }
  return <InlineAlert tone="error" title={t('shipping.sheet.cancelledBand')} />;
}

function UnitLines({ group }: { group: LineGroup }) {
  const t = useMessages();
  const title =
    group.unitCode === null
      ? t('shipping.sheet.loose')
      : t('shipping.sheet.unit', { code: group.unitCode });
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <table className="lq-plan-table">
        <thead>
          <tr>
            <th scope="col">{t('shipping.sheet.column.item')}</th>
            <th scope="col">{t('shipping.sheet.column.variant')}</th>
            <th scope="col">{t('shipping.sheet.column.place')}</th>
            <th scope="col" className="lq-qty">
              {t('shipping.sheet.column.quantity')}
            </th>
          </tr>
        </thead>
        <tbody>
          {group.lines.map((line) => (
            <tr key={line.lineNumber}>
              <td>
                {line.item.code} {line.item.name}
              </td>
              <td>{textOrDash(line.variant?.label)}</td>
              <td>{line.place.code}</td>
              <td className="lq-qty">{quantityText(line.quantity)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              {t('shipping.sheet.unitTotal')}
            </th>
            <td className="lq-qty">
              {sumQuantities(group.lines.map((line) => line.quantity))
                .map(quantityText)
                .join(', ')}
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

/** What is in the truck: the facts of the dispatch and its lines under each named unit. */
export function DispatchNote({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  const title = t('shipping.sheet.note.titleWithNumber', { number: sheet.number });
  return (
    <PrintDocument ariaLabel={title}>
      <CancelledBand sheet={sheet} />
      <header>
        <h2>{title}</h2>
      </header>
      <FactList
        entries={[
          {
            key: 'date',
            label: t('shipping.column.date'),
            value: formatPlainDate(sheet.businessDate),
          },
          { key: 'customer', label: t('shipping.column.customer'), value: sheet.customerName },
          {
            key: 'reference',
            label: t('shipping.column.customerReference'),
            value: sheet.customerReference,
          },
          {
            key: 'destination',
            label: t('shipping.form.destination'),
            value: textOrDash(sheet.destination),
          },
          { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          {
            key: 'deliveryNote',
            label: t('shipping.form.deliveryNote'),
            value: textOrDash(sheet.deliveryNoteRef),
          },
        ]}
      />
      {groupByUnit(sheet.lines).map((group) => (
        <UnitLines key={group.unitCode ?? ''} group={group} />
      ))}
      <footer>
        <ShippedAt sheet={sheet} />
      </footer>
    </PrintDocument>
  );
}
