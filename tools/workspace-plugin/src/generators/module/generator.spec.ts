import { joinPathFragments, readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import moduleGenerator, { resolveModuleLocation } from './generator';

describe('resolveModuleLocation', () => {
  it('places supporting modules under modules/supporting', () => {
    const location = resolveModuleLocation('loomtiq', 'master-data');
    expect(location.directory).toBe('products/loomtiq/modules/supporting/master-data');
    expect(location.placement).toBe('supporting');
    expect(location.schemaName).toBe('master_data');
    expect(location.projectName).toBe('loomtiq-master-data');
    expect(location.importPath).toBe('@loomtiq/master-data');
    expect(location.className).toBe('MasterData');
  });

  it('places operational modules directly under modules', () => {
    const location = resolveModuleLocation('loomtiq', 'inventory');
    expect(location.directory).toBe('products/loomtiq/modules/inventory');
    expect(location.placement).toBe('operational');
    expect(location.schemaName).toBe('inventory');
  });

  it('places a name outside the listed names beside the operational modules', () => {
    const location = resolveModuleLocation('loomtiq', 'future-module');
    expect(location.directory).toBe('products/loomtiq/modules/future-module');
    expect(location.placement).toBe('unlisted');
  });

  it('rejects names that are not kebab-case', () => {
    expect(() => resolveModuleLocation('loomtiq', 'MasterData')).toThrow(/kebab-case/);
  });
});

describe('moduleGenerator', () => {
  it('writes the drizzle schema and an empty migration journal', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { product: 'loomtiq', name: 'inventory' });
    const registration = JSON.parse(
      tree.read('products/loomtiq/modules/inventory/infra/migration.json', 'utf-8') ?? '{}',
    ) as { module: string; schema: string };
    expect(registration).toEqual({ module: 'inventory', schema: 'inventory' });
    expect(tree.exists('products/loomtiq/modules/inventory/infra/schema.ts')).toBe(true);
    expect(tree.exists('products/loomtiq/modules/inventory/infra/drizzle.config.ts')).toBe(true);
    expect(
      tree.exists('products/loomtiq/modules/inventory/infra/migrations/meta/_journal.json'),
    ).toBe(true);
    expect(tree.read('products/loomtiq/modules/inventory/infra/schema.ts', 'utf-8')).toContain(
      "moduleSchema('inventory')",
    );
    const build = JSON.parse(
      tree.read('products/loomtiq/modules/inventory/tsconfig.build.json', 'utf-8') ?? '{}',
    ) as { compilerOptions?: { paths?: Record<string, string[]> } };
    expect(build.compilerOptions?.paths?.['@loomtiq/db']).toEqual(['platform/db/dist/index.d.ts']);
  });

  it('tags a new module with exactly one runtime, server', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { product: 'loomtiq', name: 'inventory' });
    const project = JSON.parse(
      tree.read('products/loomtiq/modules/inventory/project.json', 'utf-8') ?? '{}',
    ) as { tags?: string[] };
    expect(project.tags?.filter((tag) => tag.startsWith('runtime:'))).toEqual(['runtime:server']);
  });

  it("a product module's tests keep the plain vitest config", async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { product: 'loomtiq', name: 'inventory' });
    expect(tree.read('products/loomtiq/modules/inventory/vitest.config.ts', 'utf-8')).not.toContain(
      'tsconfigPaths',
    );
  });
});

describe('moduleGenerator with an industry', () => {
  const projectPath = 'products/loomtiq/modules/inspection/project.json';

  function readTags(tree: Tree): string[] {
    const project = JSON.parse(tree.read(projectPath, 'utf-8') ?? '{}') as { tags?: string[] };
    return project.tags ?? [];
  }

  it('FPI-02 TC1 tags a product module with its industry', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, {
      tier: 'product',
      product: 'loomtiq',
      industry: 'apparel',
      name: 'inspection',
    });
    expect(readTags(tree)).toContain('industry:apparel');
  });

  it('FPI-02 TC2 writes no industry tag when none is given', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'product', product: 'loomtiq', name: 'inspection' });
    expect(readTags(tree).filter((tag) => tag.startsWith('industry:'))).toEqual([]);
  });

  it('FPI-02 TC3 refuses an industry on a core module, naming both options', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await expect(
      moduleGenerator(tree, { tier: 'core', industry: 'apparel', name: 'inspection' }),
    ).rejects.toThrow(/industry.*apparel.*tier/);
  });
});

describe('moduleGenerator with tier core', () => {
  const orgUiTags = ['tier:core', 'module:org', 'type:ui', 'runtime:web'];

  function readTags(tree: Tree, path: string): string[] {
    const project = JSON.parse(tree.read(path, 'utf-8') ?? '{}') as { tags?: string[] };
    return project.tags ?? [];
  }

  it('INV-T01 TC1 writes a core module tagged tier:core with a web UI project', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    expect(readTags(tree, 'core/inventory/project.json')).toEqual(
      expect.arrayContaining(['tier:core', 'module:inventory', 'runtime:server']),
    );
    expect(readTags(tree, 'core/inventory/ui/project.json')).toEqual(
      orgUiTags.map((tag) => tag.replace('module:org', 'module:inventory')),
    );
  });

  it('INV-T01 TC2 registers the module alias once, even when run twice', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    await expect(moduleGenerator(tree, { tier: 'core', name: 'inventory' })).rejects.toThrow(
      /already exists/,
    );
    const base = tree.read('tsconfig.base.json', 'utf-8') ?? '';
    expect(base.split('"@loomtiq/inventory"')).toHaveLength(2);
    expect(base.split('"@loomtiq/inventory/ui"')).toHaveLength(2);
  });

  it("a core module's typecheck leaves out its web ui", async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    const config = JSON.parse(tree.read('core/inventory/tsconfig.json', 'utf-8') ?? '{}') as {
      exclude?: string[];
    };
    expect(config.exclude).toEqual(['dist', 'ui/**']);
  });

  it("G02 TC1 a core module's web ui typechecks with browser and JSX settings in its own tsconfig", async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    const config = JSON.parse(tree.read('core/inventory/ui/tsconfig.json', 'utf-8') ?? '{}') as {
      extends?: string;
      compilerOptions?: Record<string, unknown>;
      include?: string[];
    };
    expect(config.extends).toBe('../../../tsconfig.base.json');
    expect(config.compilerOptions).toEqual({
      jsx: 'react-jsx',
      lib: ['es2022', 'dom', 'dom.iterable'],
      types: ['vite/client', 'vitest/globals'],
      noEmit: true,
    });
    expect(config.include).toEqual(['**/*.ts', '**/*.tsx']);
  });

  it('G02 TC1 an edition module keeps one tsconfig and no ui folder', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { product: 'loomtiq', name: 'inventory' });
    expect(tree.exists('products/loomtiq/modules/inventory/ui/tsconfig.json')).toBe(false);
  });

  it("a core module's tests resolve workspace packages", async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    expect(tree.read('core/inventory/vitest.config.ts', 'utf-8')).toContain(
      'resolve: {\n    tsconfigPaths: true,\n  },',
    );
  });

  it('writes no source file that its index.ts cannot reach', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    const root = 'core/inventory';
    const configFiles = ['infra/drizzle.config.ts', 'vitest.config.ts'];
    const isSourceFile = (path: string): boolean =>
      path.endsWith('.ts') &&
      !path.startsWith('ui/') &&
      !path.startsWith('tests/') &&
      !configFiles.includes(path);
    const written = tree
      .listChanges()
      .map((change) => change.path.slice(root.length + 1))
      .filter(isSourceFile);

    function resolveImport(from: string, specifier: string): string | undefined {
      const target = joinPathFragments(from.split('/').slice(0, -1).join('/'), specifier);
      return [`${target}.ts`, `${target}/index.ts`].find((candidate) =>
        tree.exists(joinPathFragments(root, candidate)),
      );
    }

    const reached = new Set<string>(['index.ts']);
    const queue = ['index.ts'];
    for (const file of queue) {
      const source = tree.read(joinPathFragments(root, file), 'utf-8') ?? '';
      for (const [, specifier] of source.matchAll(/from '(.[^']*)'/g)) {
        const imported = resolveImport(file, specifier ?? '');
        if (imported && !reached.has(imported)) {
          reached.add(imported);
          queue.push(imported);
        }
      }
    }

    expect(written.filter((path) => !reached.has(path))).toEqual([]);
  });
});

describe('moduleGenerator with uiOnly', () => {
  const uiFiles = [
    'core/inventory/ui/index.ts',
    'core/inventory/ui/project.json',
    'core/inventory/ui/tsconfig.json',
  ];

  function treeWithModuleWithoutUi(): Tree {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('core/inventory/project.json', '{ "name": "core-inventory" }\n');
    return tree;
  }

  it('#1449 TC1 adds only the web UI project and its alias to an existing core module', async () => {
    const tree = treeWithModuleWithoutUi();
    const pathsBefore = new Set(tree.listChanges().map((change) => change.path));

    await moduleGenerator(tree, { tier: 'core', name: 'inventory', uiOnly: true });

    const added = tree
      .listChanges()
      .map((change) => change.path)
      .filter((path) => !pathsBefore.has(path));
    expect(added.sort()).toEqual(uiFiles);
    const project = readJson<{ tags: string[] }>(tree, 'core/inventory/ui/project.json');
    expect(project.tags).toEqual(['tier:core', 'module:inventory', 'type:ui', 'runtime:web']);
    expect(tree.read('core/inventory/project.json', 'utf-8')).toBe(
      '{ "name": "core-inventory" }\n',
    );
    const base = readJson<{ compilerOptions: { paths: Record<string, string[]> } }>(
      tree,
      'tsconfig.base.json',
    );
    expect(base.compilerOptions.paths).toEqual({
      '@loomtiq/inventory/ui': ['core/inventory/ui/index.ts'],
    });
  });

  it('#1449 TC2 registers the web UI alias once when a deleted UI project is added again', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });
    uiFiles.forEach((path) => tree.delete(path));

    await moduleGenerator(tree, { tier: 'core', name: 'inventory', uiOnly: true });

    expect(uiFiles.filter((path) => !tree.exists(path))).toEqual([]);
    const base = tree.read('tsconfig.base.json', 'utf-8') ?? '';
    expect(base.split('"@loomtiq/inventory/ui"')).toHaveLength(2);
  });

  it('#1449 TC3 refuses a module that already has a web UI project, naming its path', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { tier: 'core', name: 'inventory' });

    await expect(
      moduleGenerator(tree, { tier: 'core', name: 'inventory', uiOnly: true }),
    ).rejects.toThrow('core/inventory/ui/project.json');
  });

  it('#1449 TC4 refuses a core module that does not exist, naming its directory', async () => {
    const tree = createTreeWithEmptyWorkspace();

    await expect(
      moduleGenerator(tree, { tier: 'core', name: 'inventory', uiOnly: true }),
    ).rejects.toThrow('Module does not exist: core/inventory');
    expect(uiFiles.filter((path) => tree.exists(path))).toEqual([]);
  });

  it('#1449 TC4 refuses a product module', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await moduleGenerator(tree, { product: 'loomtiq', name: 'inventory' });

    await expect(
      moduleGenerator(tree, { product: 'loomtiq', name: 'inventory', uiOnly: true }),
    ).rejects.toThrow(/uiOnly.*core/);
  });

  it('#1449 TC5 without uiOnly still refuses a module directory that exists', async () => {
    const tree = treeWithModuleWithoutUi();

    await expect(moduleGenerator(tree, { tier: 'core', name: 'inventory' })).rejects.toThrow(
      'Module directory already exists: core/inventory',
    );
  });
});
