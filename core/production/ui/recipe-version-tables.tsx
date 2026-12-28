import type { RecipeVersion } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { TitledTable } from './titled-table';

type RecipeLine = RecipeVersion['lines'][number];
type RecipeOutput = RecipeVersion['outputs'][number];

/** The unit code of a percentage. */
const PERCENT = 'P1';

const percentText = (value: string) => quantityText({ value, unit: PERCENT });

function amountText(line: RecipeLine): string {
  return 'quantity' in line ? quantityText(line.quantity) : percentText(line.percentage);
}

function LineNotes({ line }: { line: RecipeLine }) {
  const t = useMessages();
  const { linkAttributeKey, linkRule } = line;
  const takesDifference = 'balance' in line && line.balance;
  return (
    <>
      {linkAttributeKey === null || linkRule === null
        ? textOrDash(null)
        : t(`production.recipe.link.${linkRule}`, { attribute: linkAttributeKey })}
      {takesDifference ? <div>{t('production.recipe.balance')}</div> : null}
    </>
  );
}

function RecipeLineRow({ line }: { line: RecipeLine }) {
  const t = useMessages();
  const { underPercent, overPercent } = line.tolerance;
  return (
    <tr>
      <td className="lq-qty">{line.lineNo}</td>
      <td>{itemText(line.item, line.variant)}</td>
      <td>{textOrDash(line.stage)}</td>
      <td className="lq-qty">{amountText(line)}</td>
      <td>{t('production.recipe.tolerance', { under: underPercent, over: overPercent })}</td>
      <td>
        <LineNotes line={line} />
      </td>
    </tr>
  );
}

/** What the version is made from: each material with its stage, amount and tolerance. */
export function RecipeVersionLines({ version }: { version: RecipeVersion }) {
  const t = useMessages();
  const amountKey =
    version.basis === 'by_quantity'
      ? 'production.recipe.column.quantity'
      : 'production.recipe.column.percentage';
  return (
    <TitledTable
      title={t('production.recipe.lines')}
      headings={
        <>
          <th scope="col" className="lq-qty">
            {t('production.recipe.column.line')}
          </th>
          <th scope="col">{t('production.recipe.column.item')}</th>
          <th scope="col">{t('production.recipe.column.stage')}</th>
          <th scope="col" className="lq-qty">
            {t(amountKey)}
          </th>
          <th scope="col">{t('production.recipe.column.tolerance')}</th>
          <th scope="col">{t('production.recipe.column.link')}</th>
        </>
      }
    >
      {version.lines.map((line) => (
        <RecipeLineRow key={line.lineNo} line={line} />
      ))}
    </TitledTable>
  );
}

function RecipeOutputRow({ output }: { output: RecipeOutput }) {
  const t = useMessages();
  const { expected } = output;
  return (
    <tr>
      <td>{t(`production.output.role.${output.role}`)}</td>
      <td>{itemText(output.item, output.variant)}</td>
      <td className="lq-qty">
        {expected.kind === 'quantity'
          ? quantityText(expected.quantity)
          : t('production.recipe.expected.share', { percent: expected.percent })}
      </td>
    </tr>
  );
}

/** What the version brings in, and how much of each is expected. */
export function RecipeVersionOutputs({ version }: { version: RecipeVersion }) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.recipe.outputs')}
      headings={
        <>
          <th scope="col">{t('production.recipe.column.role')}</th>
          <th scope="col">{t('production.recipe.column.item')}</th>
          <th scope="col" className="lq-qty">
            {t('production.recipe.column.expected')}
          </th>
        </>
      }
    >
      {version.outputs.map((output) => (
        <RecipeOutputRow key={`${output.item.id}:${output.variant?.id ?? ''}`} output={output} />
      ))}
    </TitledTable>
  );
}
