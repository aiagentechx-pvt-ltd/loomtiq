import { randomInt } from 'node:crypto';

// No 0/O, 1/I/L: the desk reads the password out or the user types it from a screen.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GROUPS = 3;
const GROUP_LENGTH = 4;

/** A random temporary password such as `K7QF-2MXA-9PTD` (about 59 bits). It is never derived from anything. */
export function generateTemporaryPassword(): string {
  const groups: string[] = [];
  for (let group = 0; group < GROUPS; group += 1) {
    let text = '';
    for (let index = 0; index < GROUP_LENGTH; index += 1) {
      text += ALPHABET.charAt(randomInt(ALPHABET.length));
    }
    groups.push(text);
  }
  return groups.join('-');
}
