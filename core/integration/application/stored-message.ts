import { MESSAGE_LENGTH } from '../infra/delivery-schema';

/** PostgreSQL stores no text with this character in it. */
const NUL = '\u0000';

/** A message as its column takes it: cut to its length, and null when it says nothing. */
export function storedMessage(message: string): string | null {
  const characters = [...message.replaceAll(NUL, ' ').trim()];
  return characters.slice(0, MESSAGE_LENGTH).join('') || null;
}
