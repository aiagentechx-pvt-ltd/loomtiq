import { useId } from 'react';
import { Input } from '@loomtiq/ui/form';
import { CellProblem } from './cell-problem';

export interface CellInputProps {
  /** Names the box for a screen reader: the column and the row. */
  label: string;
  value: string;
  problem: string | undefined;
  onChange: (typed: string) => void;
}

/** A text box in a table cell, with what is wrong with it below. */
export function CellInput({ label, value, problem, onChange }: CellInputProps) {
  const problemId = useId();
  return (
    <>
      <Input
        aria-label={label}
        aria-describedby={problem === undefined ? undefined : problemId}
        aria-invalid={problem !== undefined}
        status={problem === undefined ? '' : 'error'}
        value={value}
        onChange={onChange}
      />
      <CellProblem id={problemId} words={problem} />
    </>
  );
}
