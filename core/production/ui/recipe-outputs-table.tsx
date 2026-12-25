import { Button, Select, type SelectOption } from '@loomtiq/ui/form';
import { recipeOutputRoles } from '@loomtiq/contracts';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { CellInput } from './cell-input';
import { CellProblem } from './cell-problem';
import { CellSelect } from './cell-select';
import { ItemCell } from './item-cell';
import { itemText } from './item-text';
import type { PickedItem } from './picked-item';
import { blankOutput, changeOfItem, type OutputDraft, type RecipeBasis } from './recipe-draft';
import { TitledTable } from './titled-table';
import type { FindItems } from './use-item-search';

export interface RecipeOutputsTableProps {
  outputs: readonly OutputDraft[];
  /** The item the recipe makes, shown as the main output. */
  mainItem: PickedItem | null;
  basis: RecipeBasis;
  units: readonly SelectOption<string>[];
  findItems: FindItems;
  /** What is wrong, by its place: `outputs.1.item`. */
  problems: Readonly<Record<string, string>>;
  onChange: (outputs: readonly OutputDraft[]) => void;
}

interface OutputRowProps extends Pick<
  RecipeOutputsTableProps,
  'mainItem' | 'basis' | 'units' | 'findItems'
> {
  output: OutputDraft;
  removeLabel: string;
  /** The words of a column with the number of this output, for a screen reader. */
  labelOf: (columnKey: MessageKey) => string;
  problemOf: (part: string) => string | undefined;
  onChange: (change: Partial<OutputDraft>) => void;
}

/** The main output is one only, and is the item of the recipe. */
const otherRoles = recipeOutputRoles.filter((role) => role !== 'main');

function RoleCell({ output, labelOf, onChange }: OutputRowProps) {
  const t = useMessages();
  if (output.role === 'main') {
    return <>{t('production.output.role.main')}</>;
  }
  return (
    <Select
      aria-label={labelOf('production.recipe.column.role')}
      value={output.role}
      options={otherRoles.map((role) => ({
        value: role,
        label: t(`production.output.role.${role}`),
      }))}
      onChange={(role) => {
        onChange({ role });
      }}
    />
  );
}

function OutputItemCell(props: OutputRowProps) {
  const { output, mainItem, findItems, labelOf, problemOf, onChange } = props;
  if (output.role === 'main') {
    return (
      <>
        {mainItem === null ? null : itemText(mainItem)}
        <CellProblem words={problemOf('item') ?? problemOf('variant')} />
      </>
    );
  }
  return (
    <ItemCell
      itemLabel={labelOf('production.recipe.column.item')}
      variantLabel={labelOf('production.recipe.column.variant')}
      item={output.item}
      variantId={output.variantId}
      findItems={findItems}
      itemProblem={problemOf('item')}
      variantProblem={problemOf('variant')}
      onChange={(chosen) => {
        onChange(changeOfItem(output.item, chosen));
      }}
    />
  );
}

/** A percentage of the batch, or for a recipe by quantity also a quantity for the base batch. */
function ExpectedCells({ output, basis, units, labelOf, problemOf, onChange }: OutputRowProps) {
  const t = useMessages();
  const isByQuantity = basis === 'by_quantity';
  return (
    <>
      {isByQuantity ? (
        <td>
          <Select
            aria-label={labelOf('production.recipeForm.expected.kind')}
            value={output.expectedKind}
            options={(['share', 'quantity'] as const).map((kind) => ({
              value: kind,
              label: t(`production.recipeForm.expected.${kind}`),
            }))}
            onChange={(expectedKind) => {
              onChange({ expectedKind });
            }}
          />
        </td>
      ) : null}
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.recipe.column.expected')}
          value={output.expected}
          problem={problemOf('expected')}
          onChange={(expected) => {
            onChange({ expected });
          }}
        />
        {isByQuantity && output.expectedKind === 'quantity' ? (
          <CellSelect
            label={labelOf('production.recipeForm.unit')}
            problem={problemOf('unit')}
            value={output.unit === '' ? undefined : output.unit}
            options={units}
            searchable
            onChange={(unit) => {
              onChange({ unit });
            }}
          />
        ) : null}
      </td>
    </>
  );
}

/** An output with its button that removes it. The main output always stays. */
function OutputRow({ onRemove, ...row }: OutputRowProps & { onRemove: () => void }) {
  const t = useMessages();
  return (
    <tr>
      <td>
        <RoleCell {...row} />
      </td>
      <td>
        <OutputItemCell {...row} />
      </td>
      <ExpectedCells {...row} />
      <td>
        {row.output.role === 'main' ? null : (
          <Button kind="link" aria-label={row.removeLabel} onClick={onRemove}>
            {t('production.recipeForm.remove')}
          </Button>
        )}
      </td>
    </tr>
  );
}

function OutputHeadings({ basis }: { basis: RecipeBasis }) {
  const t = useMessages();
  return (
    <>
      <th scope="col">{t('production.recipe.column.role')}</th>
      <th scope="col">{t('production.recipe.column.item')}</th>
      {basis === 'by_quantity' ? (
        <th scope="col">{t('production.recipeForm.expected.kind')}</th>
      ) : null}
      <th scope="col" className="lq-qty">
        {t(
          basis === 'by_quantity'
            ? 'production.recipe.column.expected'
            : 'production.recipeForm.expectedShare',
        )}
      </th>
      <th scope="col">
        <span className="lq-sr-only">{t('production.recipeForm.remove')}</span>
      </th>
    </>
  );
}

/** What the recipe version brings in: its own item first, then what else comes out. */
export function RecipeOutputsTable(props: RecipeOutputsTableProps) {
  const { outputs, problems, onChange, ...shared } = props;
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.recipe.outputs')}
      headings={<OutputHeadings basis={shared.basis} />}
      footer={
        <>
          <Button
            onClick={() => {
              onChange([...outputs, blankOutput('by_product')]);
            }}
          >
            {t('production.recipeForm.addOutput')}
          </Button>
          <CellProblem words={problems['outputs']} />
        </>
      }
    >
      {outputs.map((output, index) => (
        <OutputRow
          {...shared}
          key={output.key}
          output={output}
          removeLabel={t('production.recipeForm.removeOutput', { number: index + 1 })}
          labelOf={(columnKey) =>
            t('production.recipeForm.ofOutput', { column: t(columnKey), number: index + 1 })
          }
          problemOf={(part) => problems[`outputs.${index}.${part}`]}
          onChange={(change) => {
            onChange(
              outputs.map((other) => (other.key === output.key ? { ...other, ...change } : other)),
            );
          }}
          onRemove={() => {
            onChange(outputs.filter(({ key }) => key !== output.key));
          }}
        />
      ))}
    </TitledTable>
  );
}
