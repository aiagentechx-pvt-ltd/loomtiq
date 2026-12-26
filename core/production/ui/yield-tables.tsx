import type { ProductionOrderOutput, ProductionOrderPackingUse } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { TitledTable } from './titled-table';

function OutputRow({ output }: { output: ProductionOrderOutput }) {
  const t = useMessages();
  return (
    <tr>
      <td>{t(`production.output.role.${output.role}`)}</td>
      <td>{itemText(output.item, output.variant)}</td>
      <td className="lq-qty">{quantityText(output.expected)}</td>
      <td className="lq-qty">{quantityText(output.reported)}</td>
      <td className="lq-qty">{quantityText(output.yield)}</td>
    </tr>
  );
}

/** What was expected and reported of each output, with its yield. */
export function OutputTable({ outputs }: { outputs: readonly ProductionOrderOutput[] }) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.outputs')}
      headings={
        <>
          <th scope="col">{t('production.recipe.column.role')}</th>
          <th scope="col">{t('production.recipe.column.item')}</th>
          <th scope="col" className="lq-qty">
            {t('production.order.column.expected')}
          </th>
          <th scope="col" className="lq-qty">
            {t('production.order.column.reported')}
          </th>
          <th scope="col" className="lq-qty">
            {t('production.order.column.yield')}
          </th>
        </>
      }
    >
      {outputs.map((output) => (
        <OutputRow key={output.outputNo} output={output} />
      ))}
    </TitledTable>
  );
}

function PackingUseRow({ use }: { use: ProductionOrderPackingUse }) {
  const t = useMessages();
  const lot = textOrDash(use.bulkLot?.code);
  if (use.kind === 'not_comparable') {
    return (
      <tr>
        <td>{lot}</td>
        <td colSpan={2}>{t('production.order.cannotCompare', { attribute: use.attributeKey })}</td>
        <td className="lq-qty">{quantityText(use.consumed)}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td>{lot}</td>
      <td className="lq-qty">{quantityText(use.expected)}</td>
      <td className="lq-qty">{quantityText(use.loss)}</td>
      <td className="lq-qty">{quantityText(use.consumed)}</td>
    </tr>
  );
}

/** What packing used of each lot of the main output, and what it lost. */
export function PackingUseTable({ uses }: { uses: readonly ProductionOrderPackingUse[] }) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.packing')}
      headings={
        <>
          <th scope="col">{t('production.order.column.lot')}</th>
          <th scope="col" className="lq-qty">
            {t('production.order.column.expected')}
          </th>
          <th scope="col" className="lq-qty">
            {t('production.order.loss')}
          </th>
          <th scope="col" className="lq-qty">
            {t('production.order.column.consumed')}
          </th>
        </>
      }
    >
      {uses.map((use) => (
        <PackingUseRow key={use.bulkLot?.id ?? ''} use={use} />
      ))}
    </TitledTable>
  );
}
