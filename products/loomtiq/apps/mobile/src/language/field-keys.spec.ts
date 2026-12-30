import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { en, translatedCatalogues } from '@loomtiq/i18n';

const FIELD_KEY_PREFIXES = ['scan.', 'floor.', 'shell.connection.'];
const sourceFolders = [
  join(__dirname, '..'),
  join(__dirname, '../../../../../../platform/mobile-ui/src'),
];

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.spec\.tsx?$/.test(name))
    .map((name) => join(folder, name));
}

/** The keys the field app draws: those its sources name, plus every scan, floor and connection key. */
function fieldAppKeys(): string[] {
  const keys = new Set(
    Object.keys(en).filter((key) => FIELD_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))),
  );
  for (const file of sourceFolders.flatMap(sourceFiles)) {
    for (const match of readFileSync(file, 'utf8').matchAll(
      /['"]([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+)+)['"]/g,
    )) {
      if (match[1] !== undefined && match[1] in en) {
        keys.add(match[1]);
      }
    }
  }
  return [...keys].sort();
}

it('I18N-floor TC2 each language translates exactly the keys the field app uses', () => {
  const expected = fieldAppKeys();
  expect(expected.length).toBeGreaterThan(0);
  expect(Object.keys(translatedCatalogues).sort()).toEqual(['bn', 'hi', 'si', 'ta']);
  for (const [code, catalogue] of Object.entries(translatedCatalogues)) {
    expect({ code, keys: Object.keys(catalogue ?? {}).sort() }).toEqual({ code, keys: expected });
  }
});
