import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '@loomtiq/i18n';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.tsx?$/.test(path) && !/\.spec\.tsx?$/.test(path) ? [path] : [];
  });
}

it('F03b-1 TC5 every message key the package uses exists in the catalogue', () => {
  const keys = new Set<string>();
  for (const file of sourceFiles(__dirname)) {
    for (const match of readFileSync(file, 'utf8').matchAll(
      /'([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+)'/g,
    )) {
      keys.add(match[1] ?? '');
    }
  }
  expect(keys.size).toBeGreaterThan(0);
  expect([...keys].filter((key) => !(key in en))).toEqual([]);
});
