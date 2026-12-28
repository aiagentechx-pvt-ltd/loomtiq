import type { z } from 'zod';
import type { MessageKey } from '@loomtiq/ui/shell';
import { WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { refusalWords, type Translate } from './refusal-words';

/** What is wrong with a form. */
export interface FormProblems {
  /** By the place of the form that says it. See `ProblemReader.placeOf`. */
  places: Readonly<Record<string, string>>;
  /** Said above the form, because no field is about it. */
  summary: string | null;
}

export const noProblems: FormProblems = { places: {}, summary: null };

/** What one form knows about the paths and the rules of its command. */
export interface ProblemReader {
  /** Where the form shows a problem with this path of the command, or null when it has no such place. */
  placeOf: (path: string) => string | null;
  /** The person's words for a rule of the contract. The validator's own text is for developers. */
  issueWords: (issue: z.core.$ZodIssue, t: Translate) => string;
  /** Says that the marked fields need a correction. */
  fieldsKey: MessageKey;
}

/** Keeps the first problem of each place, and gives the words of those without one. */
function placed(
  problems: readonly { path: string; words: string }[],
  placeOf: ProblemReader['placeOf'],
) {
  const places: Record<string, string> = {};
  const unplaced: string[] = [];
  for (const { path, words } of problems) {
    const place = placeOf(path);
    if (place === null) {
      unplaced.push(words);
    } else {
      places[place] ??= words;
    }
  }
  return { places, unplaced };
}

/** What keeps the draft from being sent. */
export function problemsOfDraft(
  error: z.ZodError,
  { placeOf, issueWords, fieldsKey }: ProblemReader,
  t: Translate,
): FormProblems {
  const { places } = placed(
    error.issues.map((issue) => ({ path: issue.path.join('.'), words: issueWords(issue, t) })),
    placeOf,
  );
  return { places, summary: t(fieldsKey) };
}

/** What the server refused, at the fields it names. */
export function problemsOfRefusal(
  failure: WriteFailureBody,
  { placeOf, fieldsKey }: ProblemReader,
  t: Translate,
): FormProblems {
  const words = refusalWords(failure, t);
  const isFieldRefusal = failure.code === WriteErrorCode.invalid;
  const { places, unplaced } = placed(
    (failure.fields ?? []).map(({ field, message }) => ({
      path: field,
      words: isFieldRefusal ? message : words,
    })),
    placeOf,
  );
  if (Object.keys(places).length === 0) {
    return { places, summary: words };
  }
  return { places, summary: unplaced[0] ?? t(fieldsKey) };
}
