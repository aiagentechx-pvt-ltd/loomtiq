import type { RequestableItem } from '@loomtiq/contracts';
import {
  Button,
  Input,
  PlanTableCard,
  Select,
  unitSymbol,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  lineProblemKey,
  unitOf,
  type LineDraft,
  type Problems,
  type RaiseFormState,
} from './use-raise-material-request';

function ProblemText({ words }: { words: string | undefined }) {
  return words === undefined ? null : (
    <p className="lq-field-error" role="alert">
      {words}
    </p>
  );
}

interface LineRowProps {
  line: LineDraft;
  /** Where the line sits in the table, from zero. */
  index: number;
  /** The item's base unit, or undefined while no item is chosen. */
  unit: string | undefined;
  itemOptions: readonly SelectOption<string>[];
  problems: Problems;
  isLocked: boolean;
  canRemove: boolean;
  onChange: (change: Partial<LineDraft>) => void;
  onRemove: () => void;
}

function LineRow({
  line,
  index,
  unit,
  itemOptions,
  problems,
  isLocked,
  canRemove,
  onChange,
  onRemove,
}: LineRowProps) {
  const t = useMessages();
  const lineNo = index + 1;
  return (
    <tr>
      <td>
        <Select
          aria-label={t('inventory.raise.itemOfLine', { number: lineNo })}
          value={line.itemId}
          options={itemOptions}
          searchable
          disabled={isLocked}
          onChange={(itemId) => {
            onChange({ itemId });
          }}
        />
        <ProblemText words={problems[lineProblemKey('item', index)]} />
      </td>
      <td className="lq-qty">
        <Input
          aria-label={t('inventory.raise.quantityOfLine', { number: lineNo })}
          value={line.quantity}
          disabled={isLocked}
          onChange={(quantity) => {
            onChange({ quantity });
          }}
        />
        <ProblemText words={problems[lineProblemKey('quantity', index)]} />
      </td>
      <td>{unit === undefined ? '' : unitSymbol(unit)}</td>
      <td>
        <Button
          kind="link"
          disabled={isLocked || !canRemove}
          aria-label={t('inventory.raise.removeLine', { number: lineNo })}
          onClick={onRemove}
        >
          {t('inventory.raise.remove')}
        </Button>
      </td>
    </tr>
  );
}

function LinesTableHead() {
  const t = useMessages();
  return (
    <thead>
      <tr>
        <th scope="col">{t('inventory.column.item')}</th>
        <th scope="col" className="lq-qty">
          {t('inventory.raise.column.quantity')}
        </th>
        <th scope="col">{t('inventory.raise.column.unit')}</th>
        <th scope="col">{t('inventory.raise.column.actions')}</th>
      </tr>
    </thead>
  );
}

export function LinesTable({
  form,
  items,
}: {
  form: RaiseFormState;
  items: readonly RequestableItem[];
}) {
  const t = useMessages();
  const itemOptions = [
    { value: '', label: t('inventory.raise.chooseItem') },
    ...items.map((item) => ({ value: item.itemId, label: `${item.code} ${item.name}` })),
  ];
  return (
    <PlanTableCard
      label={t('inventory.raise.table')}
      toolbar={
        <Button disabled={form.isLocked} onClick={form.addLine}>
          {t('inventory.raise.addLine')}
        </Button>
      }
      footer={
        form.problems['lines'] === undefined ? undefined : (
          <ProblemText words={form.problems['lines']} />
        )
      }
    >
      <table className="lq-plan-table" aria-label={t('inventory.raise.table')}>
        <LinesTableHead />
        <tbody>
          {form.lines.map((line, index) => (
            <LineRow
              key={line.key}
              line={line}
              index={index}
              unit={unitOf(items, line.itemId)}
              itemOptions={itemOptions}
              problems={form.problems}
              isLocked={form.isLocked}
              canRemove={form.lines.length > 1}
              onChange={(change) => {
                form.changeLine(line.key, change);
              }}
              onRemove={() => {
                form.removeLine(line.key);
              }}
            />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
