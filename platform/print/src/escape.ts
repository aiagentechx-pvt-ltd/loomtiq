const ESCAPE_CHARACTER = '_';
const FIRST_PRINTABLE = 0x20;
const LAST_PRINTABLE = 0x7e;
const REPLACEMENT = '?';
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/** Characters ZPL reads as commands (`^`, `~`) or as the hex escape marker (`_`). */
const RESERVED = new Set(['^', '~', ESCAPE_CHARACTER]);

function hexEscape(code: number): string {
  return `${ESCAPE_CHARACTER}${code.toString(16).toUpperCase().padStart(2, '0')}`;
}

/**
 * Make a value safe for `^FH^FD...^FS`. Reserved characters and control characters become `_XX`
 * hex escapes; anything outside ASCII becomes `?` because the printer's default code page cannot show it.
 */
export function escapeFieldData(value: string): string {
  let escaped = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code > LAST_PRINTABLE) escaped += REPLACEMENT;
    else if (code < FIRST_PRINTABLE || RESERVED.has(character)) escaped += hexEscape(code);
    else escaped += character;
  }
  return escaped;
}

export function isPrintableAscii(value: string): boolean {
  return PRINTABLE_ASCII.test(value);
}
