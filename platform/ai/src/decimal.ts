/**
 * Exact USD arithmetic with decimal strings. Amounts are held as integer nano-dollars
 * (1e-9 USD) in a bigint, so no floating point number ever represents money.
 */

const SCALE = 9;
const NANO = 10n ** BigInt(SCALE);

/** Parse a non-negative decimal string such as "0.075" to nano-dollars. Digits beyond 9 places are truncated. */
export function parseNano(value: string): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw new Error(`Invalid decimal amount: ${value}`);
  const whole = BigInt(match[1] as string);
  const frac = (match[2] ?? '').padEnd(SCALE, '0').slice(0, SCALE);
  return whole * NANO + BigInt(frac);
}

/** Format nano-dollars as a decimal string with 9 fraction digits, for example "0.000150000". */
export function formatNano(nano: bigint): string {
  const whole = nano / NANO;
  const frac = (nano % NANO).toString().padStart(SCALE, '0');
  return `${whole.toString()}.${frac}`;
}

/** Add decimal strings. */
export function addDecimal(a: string, b: string): string {
  return formatNano(parseNano(a) + parseNano(b));
}

/** True when `a >= b`. */
export function gte(a: string, b: string): boolean {
  return parseNano(a) >= parseNano(b);
}
