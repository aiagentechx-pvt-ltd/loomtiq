import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webAliases } from '../alias';

const repositoryRoot = resolve(fileURLToPath(import.meta.url), '../../../../../..');
const screenFolders = '{core/*/ui,products/loomtiq/modules/*/ui,products/loomtiq/apps/web/src}';

/** A type-only import is erased before the browser asks for it, so it needs no alias. */
const VALUE_IMPORT = /^(?:import|export)\s(?!type\s)[^'"]*from\s+['"](@loomtiq\/[^'"]+)['"]/gm;

function packagesTheScreensLoad(): string[] {
  const files = globSync(`${screenFolders}/**/*.{ts,tsx}`, { cwd: repositoryRoot }).filter(
    (file) => !/\.(spec|stories)\.tsx?$/.test(file) && !/[\\/]src[\\/]test[\\/]/.test(file),
  );
  const names = files.flatMap((file) =>
    [...readFileSync(resolve(repositoryRoot, file), 'utf8').matchAll(VALUE_IMPORT)].map(
      ([, name]) => name ?? '',
    ),
  );
  return [...new Set(names)].sort();
}

describe('the web dev server', () => {
  it('#466 TC6 finds every loomtiq package the screens load', () => {
    const packages = packagesTheScreensLoad();

    expect(packages).toContain('@loomtiq/shipping/ui');
    expect(packages.filter((name) => !webAliases.some(({ find }) => find.test(name)))).toEqual([]);
  });
});
