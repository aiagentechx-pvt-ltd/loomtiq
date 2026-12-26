import { useState } from 'react';
import { useMessages } from '@loomtiq/ui/shell';
import {
  noProblems,
  problemsOfDraft,
  problemsOfRefusal,
  type FormProblems,
  type ProblemReader,
} from './form-problems';
import { useProductionCommand, type ProductionCommandOptions } from './use-production-command';

interface FormCommandOptions<Command, Result> extends Pick<
  ProductionCommandOptions<Command, Result>,
  'schema' | 'send' | 'onDone'
> {
  problemReader: ProblemReader;
  /** The rows of the form. Problems name a row by its number, so they end when a row is removed. */
  rowKeys: readonly string[];
}

/** The save of a form, with what is wrong with the last try. */
export function useFormCommand<Command extends object, Result>({
  problemReader,
  rowKeys,
  ...command
}: FormCommandOptions<Command, Result>) {
  const t = useMessages();
  const [problems, setProblems] = useState<FormProblems>(noProblems);
  const [savedRowKeys, setSavedRowKeys] = useState(rowKeys);
  const { run, isBusy, isLocked } = useProductionCommand({
    ...command,
    onInvalid: (error) => {
      setProblems(problemsOfDraft(error, problemReader, t));
    },
    onRefused: (failure) => {
      setProblems(problemsOfRefusal(failure, problemReader, t));
    },
    onNotJudged: (words) => {
      setProblems({ places: {}, summary: words });
    },
  });

  function save(body: object) {
    setProblems(noProblems);
    setSavedRowKeys(rowKeys);
    void run(body);
  }

  const hasLostRow = savedRowKeys.some((key) => !rowKeys.includes(key));
  return { save, problems: hasLostRow ? noProblems : problems, isBusy, isLocked };
}
