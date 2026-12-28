import type { z } from 'zod';
import { recipeLimits, recipeMessages } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { ProblemReader } from './form-problems';
import type { Translate } from './refusal-words';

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

export const recipeProblems: ProblemReader = {
  placeOf,
  issueWords,
  fieldsKey: 'production.recipeForm.error.fields',
};
