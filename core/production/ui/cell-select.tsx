import { useId } from 'react';
import { Select, type SelectProps } from '@loomtiq/ui/form';
import { CellProblem } from './cell-problem';

export interface CellSelectProps<Choice extends string> extends Pick<
  SelectProps<Choice>,
  'value' | 'options' | 'placeholder' | 'searchable' | 'loading' | 'onSearch' | 'onChange'
> {
  /** Names the box for a screen reader: the column and the row. */
  label: string;
  problem: string | undefined;
}

/** A choice in a table cell, with what is wrong with it below. */
export function CellSelect<Choice extends string>(props: CellSelectProps<Choice>) {
  const { label, problem, ...select } = props;
  const problemId = useId();
  return (
    <>
      <Select
        {...select}
        aria-label={label}
        aria-describedby={problem === undefined ? undefined : problemId}
        aria-invalid={problem !== undefined}
        status={problem === undefined ? '' : 'error'}
      />
      <CellProblem id={problemId} words={problem} />
    </>
  );
}
