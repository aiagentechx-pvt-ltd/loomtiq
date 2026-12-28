import type { z } from 'zod';
import { productionOrderMessages } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { ProblemReader } from './form-problems';
import type { Translate } from './refusal-words';

const wholePlaces: Readonly<Record<string, string>> = {
  itemId: 'item',
  variantId: 'variant',
  quantity: 'quantity',
  'quantity.value': 'quantity',
  'quantity.unit': 'quantity',
  productionPlaceId: 'place',
  neededBy: 'neededBy',
  recipeVersionId: 'version',
  packedOutputs: 'packed',
};

/** Where the form shows a problem with this path of the command, or null when it has no such place. */
function placeOf(path: string): string | null {
  const whole = wholePlaces[path];
  if (whole !== undefined) {
    return whole;
  }
  const [, index, part = ''] = /^packedOutputs\.(\d+)(?:\.(.+))?$/.exec(path) ?? [];
  if (index === undefined) {
    return null;
  }
  return `packed.${index}.${part.startsWith('quantity') ? 'pieces' : 'item'}`;
}

/** The rules of the contract that hold for two fields at once, or for the kind of number. */
const ruleWords: Readonly<Record<string, MessageKey>> = {
  [productionOrderMessages.wholePieces]: 'production.orderForm.error.wholePieces',
  [productionOrderMessages.packedRepeated]: 'production.orderForm.error.packedRepeated',
  [productionOrderMessages.packedIsMade]: 'production.orderForm.error.packedIsMade',
};

function issueWords(issue: z.core.$ZodIssue, t: Translate): string {
  const rule = ruleWords[issue.message];
  if (rule !== undefined) {
    return t(rule);
  }
  // What is left is a number, or something that was not chosen.
  return t(
    issue.path.at(-1) === 'value'
      ? 'production.orderForm.error.notNumber'
      : 'production.orderForm.error.required',
  );
}

export const orderProblems: ProblemReader = {
  placeOf,
  issueWords,
  fieldsKey: 'production.orderForm.error.fields',
};
