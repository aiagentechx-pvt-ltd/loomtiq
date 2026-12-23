import { useId, type ReactNode } from 'react';
import { Input, Select, type SelectOption } from '@loomtiq/ui/form';

/** What the control needs to point at the reason shown under it. */
interface ReasonProps {
  'aria-describedby': string | undefined;
  'aria-invalid': boolean;
  status: '' | 'error';
}

function WithReason({
  problem,
  children,
}: {
  problem: string | undefined;
  children: (reason: ReasonProps) => ReactNode;
}) {
  const reasonId = useId();
  const hasProblem = problem !== undefined;
  return (
    <>
      {children({
        'aria-describedby': hasProblem ? reasonId : undefined,
        'aria-invalid': hasProblem,
        status: hasProblem ? 'error' : '',
      })}
      {hasProblem ? (
        <p id={reasonId} className="lq-field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </>
  );
}

interface CellProps {
  /** Names the field and its row, because the visible name is the column's. */
  label: string;
  value: string;
  problem: string | undefined;
  onChange: (value: string) => void;
}

/** A text box in a table cell, with its reason under it. */
export function EntryCell({
  label,
  problem,
  ...input
}: CellProps & { disabled?: boolean; readOnly?: boolean }) {
  return (
    <WithReason problem={problem}>
      {(reason) => <Input aria-label={label} {...input} {...reason} />}
    </WithReason>
  );
}

/** A choice in a table cell, with its reason under it. */
export function ChoiceCell({
  label,
  value,
  problem,
  options,
  onChange,
}: CellProps & { options: readonly SelectOption<string>[] }) {
  return (
    <WithReason problem={problem}>
      {(reason) => (
        <Select
          aria-label={label}
          value={value === '' ? undefined : value}
          options={options}
          width="compact"
          onChange={onChange}
          {...reason}
        />
      )}
    </WithReason>
  );
}
