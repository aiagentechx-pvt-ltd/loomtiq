import {
  formatFiles,
  joinPathFragments,
  names,
  offsetFromRoot,
  type Tree,
  updateJson,
} from '@nx/devkit';

export const PLATFORM_LIBRARY_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export type PlatformLibraryRuntime = 'universal' | 'mobile';

export interface PlatformLibraryGeneratorSchema {
  name: string;
  runtime: PlatformLibraryRuntime;
}

export interface PlatformLibraryLocation {
  name: string;
  directory: string;
  projectName: string;
  fileName: string;
  importPath: string;
  runtime: PlatformLibraryRuntime;
  runtimeTag: string;
}

function write(tree: Tree, path: string, contents: string): void {
  tree.write(path, contents.endsWith('\n') ? contents : `${contents}\n`);
}

function pathsWithInsertedAlias(
  paths: Record<string, string[]>,
  importPath: string,
  target: string[],
): Record<string, string[]> {
  const sortedKeys = [...Object.keys(paths), importPath].sort();
  return Object.fromEntries(
    sortedKeys.map((key) => [key, key === importPath ? target : (paths[key] ?? [])]),
  );
}

function platformLibraryReadmePurpose(runtime: PlatformLibraryRuntime): string {
  if (runtime === 'mobile') {
    return 'Shared field and mobile runtime code lands here in later tasks.';
  }
  return 'Code for server, browser, and React Native lands here in later tasks.';
}

export function resolvePlatformLibraryLocation(
  name: string,
  runtime: PlatformLibraryRuntime,
): PlatformLibraryLocation {
  if (!PLATFORM_LIBRARY_PATTERN.test(name)) {
    throw new Error(
      `Library "${name}" must be kebab-case (lowercase letters, digits, and single hyphens).`,
    );
  }

  const named = names(name);
  const runtimeTag = runtime === 'mobile' ? 'runtime:mobile' : 'runtime:universal';

  return {
    name,
    directory: joinPathFragments('platform', named.fileName),
    projectName: `platform-${named.fileName}`,
    fileName: named.fileName,
    importPath: `@loomtiq/${named.fileName}`,
    runtime,
    runtimeTag,
  };
}

function writePlatformLibrarySource(tree: Tree, location: PlatformLibraryLocation): void {
  const { directory, fileName, importPath } = location;
  write(
    tree,
    joinPathFragments(directory, 'src/index.ts'),
    `/** Public API for ${importPath}. */
export const platformLibraryName = '${fileName}' as const;
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'tests/name.spec.ts'),
    `import { platformLibraryName } from '../src/index';

describe('${fileName}', () => {
  it('names the platform library', () => {
    expect(platformLibraryName).toBe('${fileName}');
  });
});
`,
  );
}

function writePlatformLibraryDocs(tree: Tree, location: PlatformLibraryLocation): void {
  const { directory, projectName, fileName, importPath, runtime, runtimeTag } = location;
  const purpose = platformLibraryReadmePurpose(runtime);
  write(
    tree,
    joinPathFragments(directory, 'README.md'),
    `# ${directory}

Platform library \`${importPath}\` (\`${runtimeTag}\`). ${purpose}

\`\`\`bash
pnpm exec nx test ${projectName}
\`\`\`
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'AGENTS.md'),
    `# ${fileName}

Work only in this folder. It is \`tier:platform\` with \`${runtimeTag}\`: do not import product or core domain modules. The public surface is \`src/index.ts\`.
`,
  );
}

function writePlatformLibraryProjectJson(
  tree: Tree,
  location: PlatformLibraryLocation,
  offset: string,
): void {
  const { directory, projectName, fileName, runtimeTag } = location;
  write(
    tree,
    joinPathFragments(directory, 'project.json'),
    JSON.stringify(
      {
        name: projectName,
        $schema: `${offset}node_modules/nx/schemas/project-schema.json`,
        projectType: 'library',
        sourceRoot: joinPathFragments(directory, 'src'),
        tags: [
          'tier:platform',
          'product:platform',
          `module:${fileName}`,
          'type:application',
          runtimeTag,
        ],
        targets: {
          build: {
            command: 'tsc -p tsconfig.build.json',
            cache: true,
            options: { cwd: directory },
            outputs: ['{projectRoot}/dist'],
          },
        },
      },
      null,
      2,
    ),
  );
}

function writePlatformLibraryTsconfigs(
  tree: Tree,
  location: PlatformLibraryLocation,
  offset: string,
): void {
  const { directory } = location;
  write(
    tree,
    joinPathFragments(directory, 'tsconfig.json'),
    JSON.stringify(
      {
        extends: `${offset}tsconfig.base.json`,
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          types: ['node', 'vitest/globals'],
          noEmit: true,
        },
        include: ['src/**/*.ts', 'tests/**/*.ts', 'vitest.config.ts'],
        exclude: ['dist'],
      },
      null,
      2,
    ),
  );
  write(
    tree,
    joinPathFragments(directory, 'tsconfig.build.json'),
    JSON.stringify(
      {
        extends: './tsconfig.json',
        compilerOptions: {
          outDir: 'dist',
          rootDir: 'src',
          module: 'commonjs',
          noEmit: false,
          declaration: true,
        },
        include: ['src/**/*.ts'],
        exclude: ['**/*.spec.ts', 'tests/**/*.ts', 'dist'],
      },
      null,
      2,
    ),
  );
  writePlatformLibraryVitestConfig(tree, directory);
}

function writePlatformLibraryVitestConfig(tree: Tree, directory: string): void {
  write(
    tree,
    joinPathFragments(directory, 'vitest.config.ts'),
    `import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
    exclude: ['dist/**', 'node_modules/**', 'tests/integration/**'],
  },
});
`,
  );
}

function writePlatformLibraryScaffold(
  tree: Tree,
  location: PlatformLibraryLocation,
  offset: string,
): void {
  writePlatformLibrarySource(tree, location);
  writePlatformLibraryDocs(tree, location);
  writePlatformLibraryProjectJson(tree, location, offset);
  writePlatformLibraryTsconfigs(tree, location, offset);
}

function registerPlatformLibraryPath(tree: Tree, location: PlatformLibraryLocation): void {
  const { directory, importPath } = location;
  updateJson(
    tree,
    'tsconfig.base.json',
    (json: { compilerOptions?: { paths?: Record<string, string[]> } }) => {
      json.compilerOptions ??= {};
      json.compilerOptions.paths ??= {};
      if (json.compilerOptions.paths[importPath]) {
        throw new Error(`TypeScript path ${importPath} already exists.`);
      }
      json.compilerOptions.paths = pathsWithInsertedAlias(json.compilerOptions.paths, importPath, [
        joinPathFragments(directory, 'src/index.ts'),
      ]);
      return json;
    },
  );
}

export async function platformLibraryGenerator(
  tree: Tree,
  schema: PlatformLibraryGeneratorSchema,
): Promise<void> {
  const location = resolvePlatformLibraryLocation(schema.name, schema.runtime);
  if (tree.exists(location.directory)) {
    throw new Error(`Platform library directory already exists: ${location.directory}`);
  }

  const offset = offsetFromRoot(location.directory);
  writePlatformLibraryScaffold(tree, location, offset);
  registerPlatformLibraryPath(tree, location);

  await formatFiles(tree);
}

export default platformLibraryGenerator;
