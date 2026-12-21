import type { JsonValue } from './method';

function canonicalValue(value: JsonValue, path: string): JsonValue {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error(
      `Parameter "${path}" is the number ${value}; write a decimal as a string such as "1.5".`,
    );
  }
  if (Array.isArray(value)) {
    return value.map((entry, index) => canonicalValue(entry, `${path}[${index}]`));
  }
  if (typeof value === 'object' && value !== null) {
    const sortedEntries = Object.entries(value)
      .sort(([firstKey], [secondKey]) => (firstKey < secondKey ? -1 : 1))
      .map(([key, entry]) => [key, canonicalValue(entry, `${path}.${key}`)]);
    return Object.fromEntries(sortedEntries);
  }
  return value;
}

/** The text an inspection stores for the parameters it was judged by: keys sorted, decimals as strings. */
export function canonicalParams(parameters: JsonValue): string {
  return JSON.stringify(canonicalValue(parameters, '$'));
}
