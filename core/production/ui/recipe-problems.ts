import type { z } from 'zod';
import { recipeLimits, recipeMessages } from '@loomtiq/contracts';
import { WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import type { MessageKey } from '@loomtiq/ui/shell';
import { recipeRefusalWords, type Translate } from './refusal-words';

/** What is wrong, by the place of the form that says it. See `placeOf`. */
export interface RecipeProblems {
  places: Readonly<Record<string, string>>;
  /** Said above the buttons, because no field is about it. */
  summary: string | null;
}

export const noProblems: RecipeProblems = { places: {}, summary: null };

/** The part of a line or an output that a path of the command is about: the whole path or its first word. */
const partPlaces: Readonly<Record<string, string>> = {
  itemId: 'item',
  variantId: 'variant',
  stage: 'stage',
  quantity: 'amount',
  'quantity.unit': 'unit',
  percentage: 'amount',
  'tolerance.underPercent': 'under',
  'tolerance.overPercent': 'over',
  linkAttributeKey: 'linkAttribute',
  linkRule: 'linkRule',
  expected: 'expected',
  'expected.quantity.unit': 'unit',
};

const wholePlaces: Readonly<Record<string, string>> = {
  'recipe.outputItemId': 'outputItem',
  'recipe.outputVariantId': 'outputVariant',
  'baseBatch.value': 'baseBatch',
  'baseBatch.unit': 'batchUnit',
  batchUnit: 'batchUnit',
  lines: 'lines',
  outputs: 'outputs',
};

/** Where the form shows a problem with this path of the command, or null when it has no such place. */
function placeOf(path: string): string | null {
  const whole = wholePlaces[path];
  if (whole !== undefined) {
    return whole;
  }
  const [, list, index, part] = /^(lines|outputs)\.(\d+)(?:\.(.+))?$/.exec(path) ?? [];
  if (list === undefined || index === undefined) {
    return null;
  }
  if (part === undefined) {
    // The server names only the row when its item or its unit does not fit the recipe.
    return `${list}.${index}.item`;
  }
  const [firstWord = part] = part.split('.');
  return `${list}.${index}.${partPlaces[part] ?? partPlaces[firstWord] ?? 'item'}`;
}

/** Keeps the first problem of each place, and gives the words of those without one. */
function placed(problems: readonly { path: string; words: string }[]) {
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

/** The rules of the contract that hold for the lists as a whole or for two fields at once. */
const ruleWords: Readonly<Record<string, MessageKey>> = {
  [recipeMessages.percentagesNotHundred]: 'production.recipeForm.sum.wrong',
  [recipeMessages.balanceLineRepeated]: 'production.recipeForm.error.balance',
  [recipeMessages.outputRepeated]: 'production.recipeForm.error.outputRepeated',
  [recipeMessages.linkIncomplete]: 'production.recipeForm.error.link',
};

const fieldWords: Readonly<Record<string, MessageKey>> = {
  underPercent: 'production.recipeForm.error.toleranceUnder',
  overPercent: 'production.recipeForm.error.toleranceOver',
  linkAttributeKey: 'production.recipeForm.error.attributeCode',
  value: 'production.recipeForm.error.notNumber',
  percentage: 'production.recipeForm.error.notNumber',
  percent: 'production.recipeForm.error.notNumber',
};

/** The person's words for a rule of the contract. The validator's own text is for developers. */
function issueWords(issue: z.core.$ZodIssue, t: Translate): string {
  const rule = ruleWords[issue.message];
  if (rule !== undefined) {
    return t(rule);
  }
  const field = String(issue.path.at(-1));
  if (field === 'stage') {
    return t('production.recipeForm.error.tooLong', { max: recipeLimits.stageLength });
  }
  // What is left is an item or a unit that was not chosen.
  return t(fieldWords[field] ?? 'production.recipeForm.error.required');
}

/** What keeps the draft from being sent. */
export function problemsOfDraft(error: z.ZodError, t: Translate): RecipeProblems {
  const { places } = placed(
    error.issues.map((issue) => ({ path: issue.path.join('.'), words: issueWords(issue, t) })),
  );
  return { places, summary: t('production.recipeForm.error.fields') };
}

/** What the server refused, at the fields it names. */
export function problemsOfRefusal(failure: WriteFailureBody, t: Translate): RecipeProblems {
  const words = recipeRefusalWords(failure, t);
  const isFieldRefusal = failure.code === WriteErrorCode.invalid;
  const { places, unplaced } = placed(
    (failure.fields ?? []).map(({ field, message }) => ({
      path: field,
      words: isFieldRefusal ? message : words,
    })),
  );
  if (Object.keys(places).length === 0) {
    return { places, summary: words };
  }
  return { places, summary: unplaced[0] ?? t('production.recipeForm.error.fields') };
}
