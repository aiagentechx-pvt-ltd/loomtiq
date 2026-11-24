/**
 * An older file existed when the readability checks were turned on. A baseline
 * may name only older files; every other file is a newer file and must pass the
 * checks with no finding.
 *
 * The older files are the paths in `older-files.txt`. When an older file is
 * renamed, rename it in that list in the same change. Nothing is ever added.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const listPath = join(dirname(fileURLToPath(import.meta.url)), 'older-files.txt');

const olderFiles = new Set(
  readFileSync(listPath, 'utf8')
    .split('\n')
    .filter((line) => line !== ''),
);

/** True when a baseline may name this path. */
export function isOlderFile(filePath) {
  return olderFiles.has(filePath.replaceAll('\\', '/'));
}
