/** Codes that form a location path: letter or digit, then letters, digits, `.`, `_` or `-`. */
export const LOCATION_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Builds the stored path for a location. A root's path is its code; a child's is
 * `parentPath/code`. Never type a path by hand.
 */
export function locationPath(parentPath: string | null, code: string): string {
  if (code.trim() === '' || code.includes('/') || !LOCATION_CODE_PATTERN.test(code)) {
    throw new Error(`Location code is not valid: ${JSON.stringify(code)}.`);
  }
  if (parentPath === null || parentPath === '') {
    return code;
  }
  return `${parentPath}/${code}`;
}
