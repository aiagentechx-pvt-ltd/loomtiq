import { MESSAGE_LENGTH } from '../infra/delivery-schema';

/** PostgreSQL stores no text with this character in it. */
const NUL = '\u0000';
/** Half of a character, as when an adapter cut a text in the middle of one. JSON columns refuse it. */
const HALF_CHARACTER = /\p{Surrogate}/gu;
const REPLACEMENT = '\ufffd';

const storable = (text: string): string =>
  text.replaceAll(NUL, ' ').replaceAll(HALF_CHARACTER, REPLACEMENT);

/** Whether PostgreSQL can store the text as it is, also inside JSON. */
export const isStorable = (text: string): boolean => storable(text) === text;

/** A message as its column takes it: cut to its length, and null when it says nothing. */
export function storedMessage(message: string): string | null {
  const characters = [...storable(message).trim()];
  return characters.slice(0, MESSAGE_LENGTH).join('') || null;
}
