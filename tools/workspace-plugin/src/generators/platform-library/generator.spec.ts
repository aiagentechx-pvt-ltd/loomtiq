import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import platformLibraryGenerator, { resolvePlatformLibraryLocation } from './generator';

function readTags(tree: Tree, path: string): string[] {
  const project = JSON.parse(tree.read(path, 'utf-8') ?? '{}') as { tags?: string[] };
  return project.tags ?? [];
}

function pathKeysFromBase(tree: Tree): string[] {
  const base = JSON.parse(tree.read('tsconfig.base.json', 'utf-8') ?? '{}') as {
    compilerOptions?: { paths?: Record<string, string[]> };
  };
  return Object.keys(base.compilerOptions?.paths ?? {});
}

describe('resolvePlatformLibraryLocation', () => {
  it('rejects names that are not kebab-case', () => {
    expect(() => resolvePlatformLibraryLocation('MobileKit', 'mobile')).toThrow(/kebab-case/);
  });
});

describe('platformLibraryGenerator', () => {
  it('F02 TC1 with universal, project.json has platform tags and the scaffold files', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await platformLibraryGenerator(tree, { name: 'sample-kit', runtime: 'universal' });

    expect(readTags(tree, 'platform/sample-kit/project.json')).toEqual([
      'tier:platform',
      'product:platform',
      'module:sample-kit',
      'type:application',
      'runtime:universal',
    ]);
    expect(tree.exists('platform/sample-kit/README.md')).toBe(true);
    expect(tree.exists('platform/sample-kit/AGENTS.md')).toBe(true);
    expect(tree.exists('platform/sample-kit/src/index.ts')).toBe(true);
    expect(tree.exists('platform/sample-kit/tsconfig.json')).toBe(true);
    expect(tree.exists('platform/sample-kit/vitest.config.ts')).toBe(true);
    const readme = tree.read('platform/sample-kit/README.md', 'utf-8') ?? '';
    expect(readme).toContain('runtime:universal');
    expect(readme).toContain('Code for server, browser, and React Native');
    expect(readme).not.toContain('Shared field and mobile runtime');
  });

  it('F02 TC2 with mobile, the runtime tag is runtime:mobile', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await platformLibraryGenerator(tree, { name: 'mobile-kit', runtime: 'mobile' });

    expect(readTags(tree, 'platform/mobile-kit/project.json')).toContain('runtime:mobile');
    expect(readTags(tree, 'platform/mobile-kit/project.json')).not.toContain('runtime:universal');
    const readme = tree.read('platform/mobile-kit/README.md', 'utf-8') ?? '';
    expect(readme).toContain('Shared field and mobile runtime code');
    expect(readme).not.toContain('Code for server, browser, and React Native');
  });

  it('F02 TC3 adds @loomtiq/<name> to tsconfig.base.json paths in sorted order', async () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write(
      'tsconfig.base.json',
      JSON.stringify(
        {
          compilerOptions: {
            paths: {
              '@loomtiq/alpha': ['platform/alpha/src/index.ts'],
              '@loomtiq/zebra': ['platform/zebra/src/index.ts'],
            },
          },
        },
        null,
        2,
      ),
    );

    await platformLibraryGenerator(tree, { name: 'middle-kit', runtime: 'universal' });

    let keys = pathKeysFromBase(tree);
    expect(keys).toEqual(['@loomtiq/alpha', '@loomtiq/middle-kit', '@loomtiq/zebra']);

    const unsortedTree = createTreeWithEmptyWorkspace();
    unsortedTree.write(
      'tsconfig.base.json',
      JSON.stringify(
        {
          compilerOptions: {
            paths: {
              '@loomtiq/org': ['core/org/index.ts'],
              '@loomtiq/money': ['platform/money/src/index.ts'],
              '@loomtiq/migration': ['platform/migration/src/index.ts'],
            },
          },
        },
        null,
        2,
      ),
    );
    await platformLibraryGenerator(unsortedTree, { name: 'mobile-kit', runtime: 'mobile' });

    keys = pathKeysFromBase(unsortedTree);
    expect(keys).toEqual([
      '@loomtiq/migration',
      '@loomtiq/mobile-kit',
      '@loomtiq/money',
      '@loomtiq/org',
    ]);
    expect(
      JSON.parse(tree.read('tsconfig.base.json', 'utf-8') ?? '{}') as {
        compilerOptions?: { paths?: Record<string, string[]> };
      },
    ).toMatchObject({
      compilerOptions: {
        paths: {
          '@loomtiq/middle-kit': ['platform/middle-kit/src/index.ts'],
        },
      },
    });
  });

  it('F02 TC4 stops when the folder or TypeScript alias already exists', async () => {
    const tree = createTreeWithEmptyWorkspace();
    await platformLibraryGenerator(tree, { name: 'taken-kit', runtime: 'universal' });

    await expect(
      platformLibraryGenerator(tree, { name: 'taken-kit', runtime: 'universal' }),
    ).rejects.toThrow(/Platform library directory already exists: platform\/taken-kit/);

    const aliasTree = createTreeWithEmptyWorkspace();
    aliasTree.write(
      'tsconfig.base.json',
      JSON.stringify(
        {
          compilerOptions: {
            paths: {
              '@loomtiq/alias-kit': ['platform/alias-kit/src/index.ts'],
            },
          },
        },
        null,
        2,
      ),
    );
    await expect(
      platformLibraryGenerator(aliasTree, { name: 'alias-kit', runtime: 'universal' }),
    ).rejects.toThrow(/TypeScript path @loomtiq\/alias-kit already exists/);
  });
});
