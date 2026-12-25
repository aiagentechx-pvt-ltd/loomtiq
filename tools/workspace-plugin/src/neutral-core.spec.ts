import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

const workspaceRoot = join(__dirname, '../../..');
const sharedTiers = ['core', 'platform'];

/**
 * Rule 8 in AGENTS.md: shared code names no industry. These are the words of the paints edition.
 * "paints" is also the rendering verb ("paints the row"), so it counts only where no object follows.
 */
const industryWords =
  /\b(coatings?|pigments?|resins?|solvents?|tinting|paints(?! (a|an|the|its|one|in)\b))\b/i;

/** Files that must name a listed word, each with its reason. */
const allowedFiles = new Map([
  [
    'core/production/tests/module-boundary.spec.ts',
    'It lists the industry words the production module may not use.',
  ],
]);

const generatedFolders = new Set(['node_modules', 'dist', 'coverage', 'migrations', '.nx']);
const textFile = /\.(tsx?|mjs|cjs|js|json|css|html|sql|md)$/;

function textFilesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return generatedFolders.has(entry.name) ? [] : textFilesIn(path);
    return textFile.test(entry.name) ? [path] : [];
  });
}

function hitsInFile(root: string, path: string): string[] {
  const shortPath = relative(root, path).split(sep).join('/');
  if (allowedFiles.has(shortPath)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => {
      const word = line.match(industryWords)?.[0];
      return word ? [`${shortPath}:${index + 1} uses "${word}"`] : [];
    });
}

/** Every use of an industry word in the shared tiers below `root`. */
function industryWordHits(root: string): string[] {
  return sharedTiers
    .flatMap((tier) => textFilesIn(join(root, tier)))
    .flatMap((path) => hitsInFile(root, path));
}

describe('shared code names no industry', () => {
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

  it('#1538 TC1 finds no industry word in core or platform', () => {
    expect(industryWordHits(workspaceRoot)).toEqual([]);
  });

  it('#1538 TC1 leaves the rendering verb alone', () => {
    plant('platform/ui/row.ts', '// The kit paints the row before the first paint.\n');
    expect(industryWordHits(plantedRoot)).toEqual([]);
  });

  it('#1538 TC2 names the file, line and word of a planted industry word', () => {
    plant('core/stock/sample.ts', "export const names = [\n  'Resin A',\n];\n");
    plant('platform/units/units.md', 'Units for paints and food.\n');
    expect(industryWordHits(plantedRoot)).toEqual([
      'core/stock/sample.ts:2 uses "Resin"',
      'platform/units/units.md:1 uses "paints"',
    ]);
  });

  it('#1538 TC2 skips migrations and built files', () => {
    plant('core/stock/infra/migrations/0001.sql', '-- resin\n');
    plant('core/stock/dist/index.js', '// resin\n');
    expect(industryWordHits(plantedRoot)).toEqual([]);
  });

  it.each([...allowedFiles])(
    '#1538 TC3 allows %s with a reason, and it still needs it',
    (path, reason) => {
      expect(reason).not.toBe('');
      expect(readFileSync(join(workspaceRoot, path), 'utf8')).toMatch(industryWords);
    },
  );
});
