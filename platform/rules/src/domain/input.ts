import { RulesInputError } from './errors';

const DECIMAL = /^-?\d+(\.\d+)?$/;
/** Field names that carry money or quantity: amount, quantity, qty, and names ending in them. */
const DECIMAL_FIELD = /^(amount|quantity|qty)$|(Amount|Quantity|Qty)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function walk(value: unknown, path: string): void {
  if (typeof value === 'number') {
    throw new RulesInputError(
      `Decision input ${path} is a JavaScript number. Amounts and quantities must be decimal strings.`,
    );
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`));
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (
        DECIMAL_FIELD.test(key) &&
        typeof child !== 'number' &&
        !(typeof child === 'string' && DECIMAL.test(child))
      ) {
        throw new RulesInputError(`Decision input ${path}.${key} must be a decimal string.`);
      }
      walk(child, `${path}.${key}`);
    }
  }
}

/**
 * Check the input and return a copy. Numbers are rejected anywhere in it, and
 * amount and quantity fields must be decimal strings. A table may compare an
 * amount with number() to pick a row, but never computes with it.
 */
export function prepareDecisionInput(input: Record<string, unknown>): Record<string, unknown> {
  walk(input, 'input');
  return { ...input };
}

/** Fail when a table rewrote an amount or quantity string it was given. */
export function assertDecimalsUnchanged(
  input: Record<string, unknown>,
  result: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(input)) {
    if (DECIMAL_FIELD.test(key) && key in result && result[key] !== value) {
      throw new Error(
        `Decision returned ${key} ${JSON.stringify(result[key])} instead of the exact input ${JSON.stringify(value)}.`,
      );
    }
  }
}
