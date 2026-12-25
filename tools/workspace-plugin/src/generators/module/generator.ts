import { formatFiles, joinPathFragments, names, offsetFromRoot, type Tree } from '@nx/devkit';
import {
  MODULE_PATTERN,
  registerWebUiPath,
  resolveCoreModuleLocation,
  typecheckExcludes,
  updateTypeScriptPaths,
  vitestConfig,
  write,
  writeCoreBarrels,
  writeCoreUiProject,
} from './core-module';

export { resolveCoreModuleLocation, writeCoreUiProject };

const OPERATIONAL_MODULES = [
  'inventory',
  'quality',
  'purchasing',
  'sales',
  'production',
  'logistics',
  'finance',
  'workforce',
  'assembly',
  'packing',
  'plating',
  'coating',
  'processing',
] as const;

const SUPPORTING_MODULES = [
  'master-data',
  'reference',
  'org',
  'access',
  'integration',
  'reporting',
] as const;

export interface ModuleGeneratorSchema {
  tier?: 'core' | 'product';
  product?: string;
  industry?: string;
  name: string;
  /** Adds the web UI project to a core module that already exists, and writes nothing else. */
  uiOnly?: boolean;
}

export type ModulePlacement = 'operational' | 'supporting' | 'unlisted' | 'core';

export interface ModuleLocation {
  product: string;
  name: string;
  directory: string;
  placement: ModulePlacement;
  tierTag: string;
  ownerLabel: string;
  projectName: string;
  className: string;
  propertyName: string;
  fileName: string;
  schemaName: string;
  importPath: string;
}

const PRODUCT_PATTERN = /^[a-z][a-z0-9]*$/;

export function resolveModuleLocation(product: string, name: string): ModuleLocation {
  if (!PRODUCT_PATTERN.test(product)) {
    throw new Error(
      `Product "${product}" must be lowercase letters and digits, starting with a letter.`,
    );
  }
  if (!MODULE_PATTERN.test(name)) {
    throw new Error(
      `Module "${name}" must be kebab-case (lowercase letters, digits, and single hyphens).`,
    );
  }

  const named = names(name);
  const placement: ModulePlacement = SUPPORTING_MODULES.includes(
    name as (typeof SUPPORTING_MODULES)[number],
  )
    ? 'supporting'
    : OPERATIONAL_MODULES.includes(name as (typeof OPERATIONAL_MODULES)[number])
      ? 'operational'
      : 'unlisted';

  const directory =
    placement === 'supporting'
      ? joinPathFragments('products', product, 'modules', 'supporting', name)
      : joinPathFragments('products', product, 'modules', name);

  return {
    product,
    name,
    directory,
    placement,
    tierTag: `product:${product}`,
    ownerLabel: `Product \`${product}\``,
    projectName: `${product}-${named.fileName}`,
    className: named.className,
    propertyName: named.propertyName,
    fileName: named.fileName,
    schemaName: named.fileName.replaceAll('-', '_'),
    importPath: `@${product}/${named.fileName}`,
  };
}

export async function moduleGenerator(tree: Tree, schema: ModuleGeneratorSchema): Promise<void> {
  const isCore = schema.tier === 'core';
  if (isCore && schema.industry !== undefined) {
    throw new Error(
      `Option "industry" (${schema.industry}) belongs to the product tier; it cannot be combined with "tier" set to core.`,
    );
  }
  if (schema.industry !== undefined && !PRODUCT_PATTERN.test(schema.industry)) {
    throw new Error(
      `Industry "${schema.industry}" must be lowercase letters and digits, starting with a letter.`,
    );
  }
  if (schema.uiOnly) {
    await addWebUiProject(tree, schema);
    return;
  }
  const location = isCore
    ? resolveCoreModuleLocation(schema.name)
    : resolveModuleLocation(schema.product ?? '', schema.name);
  if (tree.exists(location.directory)) {
    throw new Error(`Module directory already exists: ${location.directory}`);
  }
  if (location.placement === 'unlisted') {
    console.warn(
      `Module "${location.name}" is not in the operational or supporting list. Scaffolding it at ${location.directory}.`,
    );
  }

  const offset = offsetFromRoot(location.directory);
  const {
    className,
    fileName,
    schemaName,
    propertyName,
    projectName,
    directory,
    importPath,
    tierTag,
    ownerLabel,
  } = location;

  write(
    tree,
    joinPathFragments(directory, 'domain/name.ts'),
    `export const moduleName = '${fileName}';
export const postgresSchema = '${schemaName}';
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'domain/index.ts'),
    `export { moduleName, postgresSchema } from './name';
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'infra/schema.ts'),
    `import { moduleSchema } from '@loomtiq/db';

export const ${propertyName} = moduleSchema('${schemaName}');
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'infra/migration.json'),
    JSON.stringify({ module: fileName, schema: schemaName }, null, 2),
  );
  write(
    tree,
    joinPathFragments(directory, 'infra/drizzle.config.ts'),
    `import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './schema.ts',
  out: './migrations',
  schemaFilter: ['${schemaName}'],
  strict: true,
  verbose: true,
});
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'infra/migrations/meta/_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries: [] }, null, 2),
  );
  write(
    tree,
    joinPathFragments(directory, `api/${fileName}.controller.ts`),
    `import { Controller, Get } from '@nestjs/common';
import { moduleName, postgresSchema } from '../domain/name';

@Controller('${fileName}')
export class ${className}Controller {
  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
`,
  );
  write(
    tree,
    joinPathFragments(directory, `api/${fileName}.module.ts`),
    `import { Module } from '@nestjs/common';
import { ${className}Controller } from './${fileName}.controller';

@Module({
  controllers: [${className}Controller],
})
export class ${className}Module {}
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'api/index.ts'),
    `export { ${className}Module } from './${fileName}.module';
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'tests/name.spec.ts'),
    `import { moduleName, postgresSchema } from '../domain/name';

describe('${fileName}', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('${fileName}');
    expect(postgresSchema).toBe('${schemaName}');
  });
});
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'README.md'),
    `# ${fileName}

${ownerLabel}. Postgres schema \`${schemaName}.*\`. Nx tags: \`${tierTag}\`, \`module:${fileName}\`, \`type:domain\`, \`type:application\`, \`type:infra\`, \`type:api\`, \`runtime:server\`. Screens for this module go in a \`ui/\` folder with its own \`project.json\` tagged \`runtime:web\`.

Other modules import only \`index.ts\` (\`${importPath}\`).

Migrations live in \`infra/migrations\` and are applied by the platform migration runner. See \`platform/db/README.md\`.
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'AGENTS.md'),
    `# ${fileName}

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is \`index.ts\`. Postgres schema \`${schemaName}\` is configured in \`infra/\`. Add tables with a reviewed migration.
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'project.json'),
    JSON.stringify(
      {
        name: projectName,
        $schema: `${offset}node_modules/nx/schemas/project-schema.json`,
        projectType: 'library',
        sourceRoot: directory,
        tags: [
          tierTag,
          ...(schema.industry === undefined ? [] : [`industry:${schema.industry}`]),
          `module:${fileName}`,
          'type:domain',
          'type:application',
          'type:infra',
          'type:api',
          'runtime:server',
        ],
        targets: {
          build: {
            command: 'tsc -p tsconfig.build.json',
            dependsOn: [{ projects: ['platform-db'], target: 'build' }],
            cache: true,
            options: { cwd: directory },
            outputs: ['{projectRoot}/dist'],
          },
          'db:generate': {
            command: 'drizzle-kit generate --config drizzle.config.ts',
            cache: false,
            options: { cwd: joinPathFragments(directory, 'infra') },
          },
        },
      },
      null,
      2,
    ),
  );
  write(
    tree,
    joinPathFragments(directory, 'tsconfig.json'),
    JSON.stringify(
      {
        extends: `${offset}tsconfig.base.json`,
        compilerOptions: {
          module: 'commonjs',
          moduleResolution: 'bundler',
          types: ['node', 'vitest/globals'],
          noEmit: true,
        },
        include: ['**/*.ts'],
        exclude: typecheckExcludes(location),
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
          noEmit: false,
          declaration: true,
          paths: {
            '@loomtiq/db': ['platform/db/dist/index.d.ts'],
          },
        },
        include: [
          'domain/**/*.ts',
          'application/**/*.ts',
          'infra/**/*.ts',
          'api/**/*.ts',
          'index.ts',
        ],
        exclude: ['**/*.spec.ts', 'tests/**/*.ts', 'dist'],
      },
      null,
      2,
    ),
  );
  write(tree, joinPathFragments(directory, 'vitest.config.ts'), vitestConfig(location));

  if (isCore) {
    writeCoreBarrels(tree, location);
    writeCoreUiProject(tree, location);
  } else {
    writeProductBarrels(tree, location);
  }

  updateTypeScriptPaths(tree, (paths) => {
    if (paths[importPath]) {
      throw new Error(`TypeScript path ${importPath} already exists.`);
    }
    paths[importPath] = [joinPathFragments(directory, 'index.ts')];
    if (isCore) {
      registerWebUiPath(paths, location);
    }
  });

  await formatFiles(tree);
}

async function addWebUiProject(tree: Tree, schema: ModuleGeneratorSchema): Promise<void> {
  if (schema.tier !== 'core') {
    throw new Error(
      `Option "uiOnly" needs "tier" set to core; module "${schema.name}" has tier "${schema.tier ?? 'product'}".`,
    );
  }
  const location = resolveCoreModuleLocation(schema.name);
  if (!tree.exists(joinPathFragments(location.directory, 'project.json'))) {
    throw new Error(`Module does not exist: ${location.directory}`);
  }
  const uiProject = joinPathFragments(location.directory, 'ui/project.json');
  if (tree.exists(uiProject)) {
    throw new Error(`Web UI project already exists: ${uiProject}`);
  }
  writeCoreUiProject(tree, location);
  updateTypeScriptPaths(tree, (paths) => registerWebUiPath(paths, location));
  await formatFiles(tree);
}

function writeProductBarrels(tree: Tree, location: ModuleLocation): void {
  const { directory, className, fileName, propertyName, schemaName } = location;
  write(
    tree,
    joinPathFragments(directory, 'application/index.ts'),
    `/** Use cases for this module. Domain stays free of framework code. */
export const applicationLayer = 'application' as const;
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'infra/index.ts'),
    `export { ${propertyName} } from './schema';

/** Drizzle tables, repositories, RLS, and migrations for ${schemaName}.* land here. */
export const infraLayer = 'infra' as const;
`,
  );
  write(
    tree,
    joinPathFragments(directory, 'index.ts'),
    `export { ${className}Module } from './api/${fileName}.module';
export { moduleName, postgresSchema } from './domain/name';
`,
  );
}

export default moduleGenerator;
