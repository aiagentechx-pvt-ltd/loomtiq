import { joinPathFragments, names, offsetFromRoot, type Tree, updateJson } from '@nx/devkit';
import type { ModuleLocation } from './generator';

export const MODULE_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function resolveCoreModuleLocation(name: string): ModuleLocation {
  if (!MODULE_PATTERN.test(name)) {
    throw new Error(
      `Module "${name}" must be kebab-case (lowercase letters, digits, and single hyphens).`,
    );
  }

  const named = names(name);
  return {
    product: '',
    name,
    directory: joinPathFragments('core', name),
    placement: 'core',
    tierTag: 'tier:core',
    ownerLabel: 'Tier `core`',
    projectName: `core-${named.fileName}`,
    className: named.className,
    propertyName: named.propertyName,
    fileName: named.fileName,
    schemaName: named.fileName.replaceAll('-', '_'),
    importPath: `@loomtiq/${named.fileName}`,
  };
}

export function write(tree: Tree, path: string, contents: string): void {
  tree.write(path, contents.endsWith('\n') ? contents : `${contents}\n`);
}

export function writeCoreUiProject(tree: Tree, location: ModuleLocation): void {
  const uiDirectory = joinPathFragments(location.directory, 'ui');
  write(tree, joinPathFragments(uiDirectory, 'index.ts'), 'export {};');
  write(
    tree,
    joinPathFragments(uiDirectory, 'project.json'),
    JSON.stringify(
      {
        name: `${location.projectName}-ui`,
        $schema: `${offsetFromRoot(uiDirectory)}node_modules/nx/schemas/project-schema.json`,
        projectType: 'library',
        sourceRoot: uiDirectory,
        tags: [location.tierTag, `module:${location.fileName}`, 'type:ui', 'runtime:web'],
        targets: {},
      },
      null,
      2,
    ),
  );
  write(
    tree,
    joinPathFragments(uiDirectory, 'tsconfig.json'),
    JSON.stringify(
      {
        extends: `${offsetFromRoot(uiDirectory)}tsconfig.base.json`,
        compilerOptions: {
          jsx: 'react-jsx',
          lib: ['es2022', 'dom', 'dom.iterable'],
          types: ['vite/client', 'vitest/globals'],
          noEmit: true,
        },
        include: ['**/*.ts', '**/*.tsx'],
      },
      null,
      2,
    ),
  );
}

type TypeScriptPaths = Record<string, string[]>;

export function updateTypeScriptPaths(tree: Tree, change: (paths: TypeScriptPaths) => void): void {
  updateJson(
    tree,
    'tsconfig.base.json',
    (json: { compilerOptions?: { paths?: TypeScriptPaths } }) => {
      json.compilerOptions ??= {};
      json.compilerOptions.paths ??= {};
      change(json.compilerOptions.paths);
      return json;
    },
  );
}

export function registerWebUiPath(paths: TypeScriptPaths, location: ModuleLocation): void {
  paths[`${location.importPath}/ui`] = [joinPathFragments(location.directory, 'ui/index.ts')];
}

/** A core module's web UI has its own `ui/tsconfig.json`, so the server project leaves all of `ui/` out. */
export function typecheckExcludes(location: ModuleLocation): string[] {
  return location.placement === 'core' ? ['dist', 'ui/**'] : ['dist'];
}

/** A core module imports workspace packages such as `@loomtiq/contracts`, so its tests read the tsconfig paths. */
export function vitestConfig(location: ModuleLocation): string {
  const resolve =
    location.placement === 'core' ? '  resolve: {\n    tsconfigPaths: true,\n  },\n' : '';
  return `import { defineConfig } from 'vitest/config';

export default defineConfig({
${resolve}  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts', '**/*.spec.ts'],
  },
});
`;
}

/** Every file a core module starts with is reachable from its `index.ts`; a layer with nothing real yet gets no barrel. */
export function writeCoreBarrels(tree: Tree, location: ModuleLocation): void {
  const { directory, propertyName } = location;
  write(
    tree,
    joinPathFragments(directory, 'infra/index.ts'),
    `export { ${propertyName} } from './schema';`,
  );
  write(
    tree,
    joinPathFragments(directory, 'index.ts'),
    `export { ${location.className}Module } from './api';
export { moduleName, postgresSchema } from './domain';
export { ${propertyName} } from './infra';`,
  );
}
