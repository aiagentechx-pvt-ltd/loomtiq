import { stockStatuses } from '@loomtiq/contracts';
import { z } from 'zod';
import { locationTypeSchema } from './location-type';

const stockStateKeyLength = 40;

/** What a line gets when no rule matches. A pack should not reuse it as a rule's key. */
export const unclassifiedStateKey = 'unclassified';

const code = z
  .string()
  .min(1, 'Key is required.')
  .max(stockStateKeyLength, `Key must be at most ${stockStateKeyLength} characters.`)
  .regex(/^[a-z0-9_]+$/, 'Key uses lowercase letters, digits and underscores.');

export const stockStateKeySchema = code;

function nonEmptyList<T extends z.ZodType>(item: T, field: string) {
  return z.array(item).min(1, `${field} must list at least one value, or be left out.`).optional();
}

const stockStateRuleSchema = z.object({
  stateKey: code,
  locationTypes: nonEmptyList(locationTypeSchema, 'Location types'),
  statuses: nonEmptyList(z.enum(stockStatuses), 'Statuses'),
  statusReasons: nonEmptyList(code, 'Status reasons'),
});

export type StockStateRule = z.infer<typeof stockStateRuleSchema>;

function matchesEverything(rule: StockStateRule): boolean {
  return (
    rule.locationTypes === undefined &&
    rule.statuses === undefined &&
    rule.statusReasons === undefined
  );
}

/** Rules are tried in order, so a rule after a match-everything rule is dead. */
export const stockStateRulesSchema = z
  .array(stockStateRuleSchema)
  .min(1, 'Rules must list at least one rule.')
  .superRefine((rules, ctx) => {
    const firstCatchAll = rules.findIndex(matchesEverything);
    if (firstCatchAll === -1 || firstCatchAll === rules.length - 1) {
      return;
    }
    const position = firstCatchAll + 2;
    ctx.addIssue({
      code: 'custom',
      path: [firstCatchAll + 1],
      message: `Rule ${position} can never match: rule ${position - 1} matches every line.`,
    });
  });

export interface StockStateInput {
  readonly locationType: string;
  readonly status: (typeof stockStatuses)[number];
  readonly statusReason: string | null;
}

/** An absent list matches anything; a missing value matches only an absent list. */
function listAllows(list: readonly string[] | undefined, value: string | null): boolean {
  if (list === undefined) {
    return true;
  }
  return value !== null && list.includes(value);
}

/** The key of the first rule that fits the line, or `unclassifiedStateKey`. */
export function classifyStockState(
  rules: readonly StockStateRule[],
  line: StockStateInput,
): string {
  const match = rules.find(
    (rule) =>
      listAllows(rule.locationTypes, line.locationType) &&
      listAllows(rule.statuses, line.status) &&
      listAllows(rule.statusReasons, line.statusReason),
  );
  return match?.stateKey ?? unclassifiedStateKey;
}
