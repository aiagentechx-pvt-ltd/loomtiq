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
}

/** The save of a form, with what is wrong with the last try. */
export function useFormCommand<Command extends object, Result>({
  problemReader,
  ...command
}: FormCommandOptions<Command, Result>) {
  const t = useMessages();
  const [problems, setProblems] = useState<FormProblems>(noProblems);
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
    void run(body);
  }

  return { save, problems, isBusy, isLocked };
}
