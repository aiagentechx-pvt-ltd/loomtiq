import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

const workspaceRoot = join(__dirname, '../../..');
const sharedTiers = ['core', 'platform'];

/**
 * Rule 8 in AGENTS.md: shared code names no industry. These are the words of the paints edition;
 * `platform/ui/src/neutral-words.spec.ts` and `core/production/tests/module-boundary.spec.ts` keep
 * lists for their own folders. "paints" is also the rendering verb ("paints the row"), so it counts
 * only where no object follows.
 */
const paintsWords =
  /\b(coatings?|pigments?|resins?|solvents?|tinting|paints(?! (a|an|the|its|one|in)\b))\b/i;

/** Files that must name a listed word, each with its reason. */
const allowedFiles = new Map([
  [
    'core/production/tests/module-boundary.spec.ts',
    'It lists the industry words the production module may not use.',
  ],
  [
    'platform/i18n/tests/production-words.spec.ts',
    'It lists the industry words the production texts may not use.',
  ],
  [
    'platform/i18n/tests/item-keys.spec.ts',
    'It lists the industry words the item texts may not use.',
  ],
]);

/** Built files, and migrations: a merged one is never edited (rule 7), so a word in it cannot be fixed. */
const skippedFolders = new Set(['node_modules', 'dist', 'coverage', 'migrations', '.nx']);
const textFile = /\.(tsx?|mjs|cjs|js|json|css|html|sql|md)$/;

function textFilesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return skippedFolders.has(entry.name) ? [] : textFilesIn(path);
    return textFile.test(entry.name) ? [path] : [];
  });
}

/** `solventPercent` and `solvent_percent` as separate words. */
function splitIdentifiers(line: string): string {
  return line.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
}

function hitsInFile(root: string, path: string): string[] {
  const shortPath = relative(root, path).split(sep).join('/');
  if (allowedFiles.has(shortPath)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => {
      const word = splitIdentifiers(line).match(paintsWords)?.[0];
      return word ? [`${shortPath}:${index + 1} uses "${word}"`] : [];
    });
}

/** Every use of a word of the paints edition in the shared tiers below `root`. */
function paintsWordHits(root: string): string[] {
  return sharedTiers
    .flatMap((tier) => textFilesIn(join(root, tier)))
    .flatMap((path) => hitsInFile(root, path));
}

describe('shared code uses no word of the paints edition', () => {
  let plantedRoot: string;

  function plant(shortPath: string, text: string): void {
    const path = join(plantedRoot, shortPath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }

  beforeEach(() => {
    plantedRoot = mkdtempSync(join(tmpdir(), 'neutral-core-'));
    for (const tier of sharedTiers) mkdirSync(join(plantedRoot, tier));
  });

  afterEach(() => {
    rmSync(plantedRoot, { recursive: true });
  });

  it('#1538 TC1 finds no such word in core or platform', () => {
    expect(paintsWordHits(workspaceRoot)).toEqual([]);
  });

  it('#1538 TC1 leaves the rendering verb alone', () => {
    plant('platform/ui/row.ts', '// The kit paints the row before the first paint.\n');
    expect(paintsWordHits(plantedRoot)).toEqual([]);
  });

  it('#1538 TC2 names the file, line and word where one is planted', () => {
    plant('core/stock/sample.ts', "export const names = [\n  'Resin A',\n];\n");
    plant('platform/units/units.md', 'Units for paints and food.\n');
    expect(paintsWordHits(plantedRoot)).toEqual([
      'core/stock/sample.ts:2 uses "Resin"',
      'platform/units/units.md:1 uses "paints"',
    ]);
  });

  it('#1538 TC2 skips migrations and built files', () => {
    plant('core/stock/infra/migrations/0001.sql', '-- resin\n');
    plant('core/stock/dist/index.js', '// resin\n');
    expect(paintsWordHits(plantedRoot)).toEqual([]);
  });

  it('#1538 TC2 finds a word inside an identifier, and none across two words of one', () => {
    plant('core/stock/lot.ts', 'const solventPercent = row.resin_lot;\nconst expiresIn = 1;\n');
    expect(paintsWordHits(plantedRoot)).toEqual(['core/stock/lot.ts:1 uses "solvent"']);
  });

  it.each([...allowedFiles.keys()])('#1538 TC3 still needs the exception for %s', (path) => {
    expect(readFileSync(join(workspaceRoot, path), 'utf8')).toMatch(paintsWords);
  });
});
