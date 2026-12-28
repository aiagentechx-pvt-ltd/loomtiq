import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webAliases } from '../alias';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(webRoot, '../../../..');

const aliases: Record<string, string> = {
  '@loomtiq/ui/shell': 'platform/ui/src/shell/entry.ts',
  '@loomtiq/ui/layout-screen': 'platform/ui/src/shell/layout/screen/entry.ts',
  '@loomtiq/ui/form': 'platform/ui/src/form/entry.ts',
  '@loomtiq/ui/grid': 'platform/ui/src/grid/index.ts',
  '@loomtiq/ui': 'platform/ui/src/index.ts',
  '@loomtiq/org/ui': 'core/org/ui/index.ts',
  '@loomtiq/master-data/ui': 'core/master-data/ui/index.ts',
  '@loomtiq/workforce/ui': 'core/workforce/ui/index.ts',
  '@loomtiq/access/ui': 'core/access/ui/index.ts',
  '@loomtiq/contracts': 'core/contracts/src/index.ts',
  '@loomtiq/write/envelope': 'platform/write/src/envelope.ts',
};

const MESSAGE_CATALOGUE = '@loomtiq/i18n';

function resolveImport(fromFile: string, spec: string): string | undefined {
  if (spec.startsWith('.')) {
    return existing(join(dirname(fromFile), spec));
  }
  if (spec === MESSAGE_CATALOGUE) {
    return webAliases.find(({ find }) => find.test(spec))?.replacement;
  }
  const mapped = aliases[spec];
  return mapped ? existing(join(repoRoot, mapped)) : undefined;
}

function existing(base: string): string | undefined {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

function localImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  for (const match of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const line = text.slice(0, match.index).split('\n').at(-1) ?? '';
    if (line.includes('import type') || line.trimStart().startsWith('export type')) {
      continue;
    }
    if (match[1]) {
      specs.push(match[1]);
    }
  }
  for (const match of text.matchAll(/import\s+['"]([^'"]+)['"]/g)) {
    if (match[1]) {
      specs.push(match[1]);
    }
  }
  return specs;
}

/** Every file the login page loads before any route's dynamic import. */
function staticGraph(): Set<string> {
  const seen = new Set<string>();
  const pending = [join(webRoot, 'src/main.tsx')];
  while (pending.length > 0) {
    const file = pending.pop();
    if (!file || seen.has(file)) {
      continue;
    }
    seen.add(file);
    for (const spec of localImports(file)) {
      const next = resolveImport(file, spec);
      if (next) {
        pending.push(next);
      }
    }
  }
  return seen;
}

describe('web entry chunk', () => {
  it('does not load AG Grid, the form entry, or a screen module', () => {
    const seen = staticGraph();
    const offenders = [...seen].filter((file) => {
      const text = readFileSync(file, 'utf8');
      return (
        text.includes('ag-grid') ||
        text.includes('react-hook-form') ||
        text.includes('@loomtiq/ui/grid') ||
        text.includes('@loomtiq/ui/form') ||
        text.includes('@loomtiq/org/ui') ||
        text.includes('@loomtiq/master-data/ui') ||
        text.includes('@loomtiq/workforce/ui') ||
        text.includes('@loomtiq/access/ui')
      );
    });
    expect(offenders).toEqual([]);
    expect(seen.size).toBeGreaterThan(5);
  });

  it('keeps the Layout and colours screen out of the entry chunk', () => {
    const screen = join(repoRoot, 'platform/ui/src/shell/layout/screen') + sep;
    const reached = [...staticGraph()].filter(
      (file) => file.startsWith(screen) || file.includes('layout-screen-page'),
    );
    expect(reached).toEqual([]);
    const routes = readFileSync(join(webRoot, 'src/modules/routes.tsx'), 'utf8');
    expect(routes).toContain("import('../shell/layout-screen-page')");
    expect(routes).not.toContain("from '../shell/layout-screen-page'");
  });

  it('#2228 TC1 loads the English words and no other language before sign-in', () => {
    const messages = join(repoRoot, 'platform/i18n/src') + sep;
    const loaded = [...staticGraph()]
      .filter((file) => file.startsWith(messages))
      .map((file) => file.slice(messages.length));
    expect(loaded.sort()).toEqual(['en.ts', 'english.ts']);
  });

  it('loads the sign-in page but not its credential form', () => {
    const seen = staticGraph();
    expect(seen.has(join(repoRoot, 'platform/ui/src/shell/sign-in-page.tsx'))).toBe(true);
    expect(seen.has(join(repoRoot, 'platform/ui/src/shell/sign-in-form.tsx'))).toBe(false);
  });

  // Full zod added about 87 kB to the sign-in bundle; zod/mini is what the layout needs.
  it('loads zod on the sign-in path only as zod/mini', () => {
    const fullZod = [...staticGraph()].filter((file) =>
      /from\s+['"]zod['"]/.test(readFileSync(file, 'utf8')),
    );
    expect(fullZod).toEqual([]);
    expect(staticGraph().has(join(repoRoot, 'platform/ui/src/shell/layout/config.ts'))).toBe(true);
  });

  it('#1474 TC6 loads each item page through its own route import', () => {
    const itemRoutes = readFileSync(join(webRoot, 'src/modules/master-data-routes.ts'), 'utf8');
    for (const page of ['item-list-page', 'item-page', 'item-import-page']) {
      expect(itemRoutes).toContain(`import('./master-data/${page}')`);
      expect([...staticGraph()].filter((file) => file.includes(`/${page}.`))).toEqual([]);
    }
  });

  it('loads screens through route imports', () => {
    const registry = readFileSync(join(webRoot, 'src/modules/registry.ts'), 'utf8');
    expect(registry).not.toContain('note-page');
    expect(registry).toContain("import('./master-data/organisation-page')");
    expect(registry).not.toContain("from './master-data/organisation-page'");
    expect(registry).toContain("import('./access/users-page')");
    expect(registry).toContain("import('./access/roles-page')");
    expect(registry).not.toContain("from './access/users-page'");
    expect(registry).not.toContain("from './access/roles-page'");
    expect(registry).toContain("import('./access/policy-page')");
    expect(registry).not.toContain("from './access/policy-page'");
    expect(registry).toContain("import('./master-data/company-page')");
    expect(registry).not.toContain("from './master-data/company-page'");
    expect(registry).toContain("import('./master-data/branch-page')");
    expect(registry).not.toContain("from './master-data/branch-page'");
    expect(registry).toContain("import('./workforce/employee-page')");
    expect(registry).not.toContain("from './workforce/employee-page'");
  });
});
