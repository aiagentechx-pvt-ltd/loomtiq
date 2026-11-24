const E164 = /^\+[1-9]\d{6,14}$/;

/** True when the value is already a clean E.164 number: `+`, country code, up to 15 digits in all. */
export function isE164(value: string): boolean {
  return E164.test(value);
}

/**
 * Removes spaces, dots, dashes and brackets from a number that starts with `+` and
 * returns it if the result is valid E.164, otherwise `null`. No country is ever
 * guessed: a number without `+` and a country code is rejected.
 */
export function normalizeE164(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith('+')) return null;
  const cleaned = '+' + trimmed.slice(1).replace(/[\s.\-()]/g, '');
  return isE164(cleaned) ? cleaned : null;
}

export class InvalidPhoneNumberError extends Error {
  constructor() {
    super('Phone number must be in international format, for example +14155550123');
    this.name = 'InvalidPhoneNumberError';
  }
}

export function assertE164(value: string): string {
  const normalized = normalizeE164(value);
  if (!normalized) throw new InvalidPhoneNumberError();
  return normalized;
}
