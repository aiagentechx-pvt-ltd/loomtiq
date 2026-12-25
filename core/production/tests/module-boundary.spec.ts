import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const moduleFolder = process.cwd();
const coreFolder = join(moduleFolder, '..');
const peerModules = readdirSync(coreFolder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !['contracts', 'production'].includes(entry.name))
  .map((entry) => entry.name);
/** A path below a peer's `index.ts`, by its package name or by its folder. A peer's screens have a public entry, `/ui`. */
const peerInternals = new RegExp(
  `from '(@loomtiq/(${peerModules.join('|')})/(?!ui')|(\\.\\./)+(${peerModules.join('|')})/)`,
);
const productionImport = /from '(@loomtiq\/production|(\.\.\/)+production)\b/;
/** The industries this product serves or plans, by the words only they use. */
const industryWords =
  /\b(apparel|garments?|fabrics?|sewing|paints?|coatings?|pigments?|resins?|solvents?|tinting|brewing|pharma)\b/i;
const generatedFolders = /(^|\/)(dist|node_modules|migrations)\//;

function filesIn(folder: string, names: RegExp): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => names.test(file) && !generatedFolders.test(file))
    .map((file) => join(folder, file));
}

function filesMatching(files: string[], pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
}

describe('production module boundary', () => {
  it('#1484 TC3 imports another module only through its index.ts', () => {
    const files = filesIn(moduleFolder, /\.tsx?$/);
    expect(peerModules).toContain('inventory');
    expect(files).toContain(join(moduleFolder, 'index.ts'));
    expect(filesMatching(files, peerInternals)).toEqual([]);
  });

  it('#1484 TC4 is not imported by inventory', () => {
    const inventoryFiles = filesIn(join(coreFolder, 'inventory'), /\.tsx?$/);
    expect(inventoryFiles.length).toBeGreaterThan(0);
    expect(filesMatching(inventoryFiles, productionImport)).toEqual([]);
  });

  it('#1484 TC5 names no industry', () => {
    const thisSpec = join(moduleFolder, 'tests/module-boundary.spec.ts');
    const files = filesIn(moduleFolder, /\.(tsx?|json|md)$/).filter((file) => file !== thisSpec);
    expect(files).toContain(join(moduleFolder, 'README.md'));
    expect(filesMatching(files, industryWords)).toEqual([]);
  });
});
