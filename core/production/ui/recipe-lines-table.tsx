import { Button, Checkbox, type SelectOption } from '@loomtiq/ui/form';
import { recipeLinkRules } from '@loomtiq/contracts';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { CellInput } from './cell-input';
import { CellProblem } from './cell-problem';
import { CellSelect } from './cell-select';
import { ItemCell } from './item-cell';
import { changeOfItem } from './picked-item';
import { blankLine, type LineDraft, type RecipeBasis } from './recipe-draft';
import { TitledTable } from './titled-table';
import type { FindItems } from './use-item-search';

export interface RecipeLinesTableProps {
  lines: readonly LineDraft[];
  basis: RecipeBasis;
  units: readonly SelectOption<string>[];
  findItems: FindItems;
  /** What is wrong, by its place: `lines.0.item`. */
  problems: Readonly<Record<string, string>>;
  onChange: (lines: readonly LineDraft[]) => void;
}

interface LineCellsProps extends Pick<RecipeLinesTableProps, 'units' | 'findItems'> {
  line: LineDraft;
  /** The words of a column with the number of this line, for a screen reader. */
  labelOf: (columnKey: MessageKey) => string;
  problemOf: (part: string) => string | undefined;
  onChange: (change: Partial<LineDraft>) => void;
}

function LinkCell({ line, labelOf, problemOf, onChange }: LineCellsProps) {
  const t = useMessages();
  return (
    <>
      <CellInput
        label={labelOf('production.recipeForm.linkAttribute')}
        value={line.linkAttribute}
        problem={problemOf('linkAttribute')}
        onChange={(linkAttribute) => {
          onChange({ linkAttribute });
        }}
      />
      <CellSelect
        label={labelOf('production.recipeForm.linkRule')}
        problem={problemOf('linkRule')}
        value={line.linkRule}
        options={[
          { value: '', label: t('production.recipeForm.linkRule.none') },
          ...recipeLinkRules.map((rule) => ({
            value: rule,
            label: t(`production.recipeForm.linkRule.${rule}`),
          })),
        ]}
        onChange={(linkRule) => {
          onChange({ linkRule });
        }}
      />
    </>
  );
}

function QuantityCells(props: LineCellsProps) {
  const { line, units, labelOf, problemOf, onChange } = props;
  return (
    <>
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.recipe.column.quantity')}
          value={line.amount}
          problem={problemOf('amount')}
          onChange={(amount) => {
            onChange({ amount });
          }}
        />
        <CellSelect
          label={labelOf('production.recipeForm.unit')}
          problem={problemOf('unit')}
          value={line.unit === '' ? undefined : line.unit}
          options={units}
          searchable
          onChange={(unit) => {
            onChange({ unit });
          }}
        />
      </td>
      <td>
        <LinkCell {...props} />
      </td>
    </>
  );
}

function PercentageCells({ line, labelOf, problemOf, onChange }: LineCellsProps) {
  return (
    <>
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.recipe.column.percentage')}
          value={line.amount}
          problem={problemOf('amount')}
          onChange={(amount) => {
            onChange({ amount });
          }}
        />
      </td>
      <td>
        <Checkbox
          aria-label={labelOf('production.recipeForm.balance')}
          checked={line.isBalance}
          onChange={(isBalance) => {
            onChange({ isBalance });
          }}
        />
      </td>
    </>
  );
}

function ToleranceCells({ line, labelOf, problemOf, onChange }: LineCellsProps) {
  return (
    <>
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.recipeForm.under')}
          value={line.under}
          problem={problemOf('under')}
          onChange={(under) => {
            onChange({ under });
          }}
        />
      </td>
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.recipeForm.over')}
          value={line.over}
          problem={problemOf('over')}
          onChange={(over) => {
            onChange({ over });
          }}
        />
      </td>
    </>
  );
}

function LineRow(
  props: LineCellsProps & {
    basis: RecipeBasis;
    removeLabel: string;
    /** Absent for the only line, because a recipe has at least one. */
    onRemove?: () => void;
  },
) {
  const { line, basis, findItems, labelOf, problemOf, onChange, removeLabel, onRemove } = props;
  const t = useMessages();
  const Amount = basis === 'by_quantity' ? QuantityCells : PercentageCells;
  return (
    <tr>
      <td>
        <ItemCell
          itemLabel={labelOf('production.recipe.column.item')}
          variantLabel={labelOf('production.recipe.column.variant')}
          item={line.item}
          variantId={line.variantId}
          findItems={findItems}
          itemProblem={problemOf('item')}
          variantProblem={problemOf('variant')}
          onChange={(chosen) => {
            onChange(changeOfItem(line.item, chosen));
          }}
        />
      </td>
      <td>
        <CellInput
          label={labelOf('production.recipe.column.stage')}
          value={line.stage}
          problem={problemOf('stage')}
          onChange={(stage) => {
            onChange({ stage });
          }}
        />
      </td>
      <Amount {...props} />
      <ToleranceCells {...props} />
      <td>
        {onRemove === undefined ? null : (
          <Button kind="link" aria-label={removeLabel} onClick={onRemove}>
            {t('production.recipeForm.remove')}
          </Button>
        )}
      </td>
    </tr>
  );
}

function LineHeadings({ basis }: { basis: RecipeBasis }) {
  const t = useMessages();
  const isByQuantity = basis === 'by_quantity';
  return (
    <>
      <th scope="col">{t('production.recipe.column.item')}</th>
      <th scope="col">{t('production.recipe.column.stage')}</th>
      <th scope="col" className="lq-qty">
        {t(
          isByQuantity
            ? 'production.recipe.column.quantity'
            : 'production.recipe.column.percentage',
        )}
      </th>
      <th scope="col">
        {t(isByQuantity ? 'production.recipe.column.link' : 'production.recipeForm.balance')}
      </th>
      <th scope="col" className="lq-qty">
        {t('production.recipeForm.under')}
      </th>
      <th scope="col" className="lq-qty">
        {t('production.recipeForm.over')}
      </th>
      <th scope="col">
        <span className="lq-sr-only">{t('production.recipeForm.remove')}</span>
      </th>
    </>
  );
}

/** The materials of a recipe version, one row each, as they are typed. */
export function RecipeLinesTable(props: RecipeLinesTableProps) {
  const { lines, basis, units, findItems, problems, onChange } = props;
  const t = useMessages();
  const changeLine = (key: string, change: Partial<LineDraft>) => {
    onChange(lines.map((line) => (line.key === key ? { ...line, ...change } : line)));
  };
  return (
    <TitledTable
      title={t('production.recipe.lines')}
      headings={<LineHeadings basis={basis} />}
      footer={
        <>
          <Button
            onClick={() => {
              // A material mostly belongs to the stage of the one before it.
              onChange([...lines, blankLine(lines.at(-1)?.stage)]);
            }}
          >
            {t('production.recipeForm.addLine')}
          </Button>
          <p className="lq-field-hint">{t('production.recipeForm.stage.hint')}</p>
          {basis === 'by_quantity' ? (
            <p className="lq-field-hint">{t('production.recipeForm.link.hint')}</p>
          ) : null}
          <CellProblem words={problems['lines']} />
        </>
      }
    >
      {lines.map((line, index) => (
        <LineRow
          key={line.key}
          line={line}
          basis={basis}
          units={units}
          findItems={findItems}
          labelOf={(columnKey) =>
            t('production.recipeForm.ofLine', { column: t(columnKey), number: index + 1 })
          }
          problemOf={(part) => problems[`lines.${index}.${part}`]}
          onChange={(change) => {
            changeLine(line.key, change);
          }}
          removeLabel={t('production.recipeForm.removeLine', { number: index + 1 })}
          onRemove={
            lines.length === 1
              ? undefined
              : () => {
                  onChange(lines.filter(({ key }) => key !== line.key));
                }
          }
        />
      ))}
    </TitledTable>
  );
}
