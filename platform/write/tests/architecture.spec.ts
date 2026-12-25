import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { findWorkspaceRoot } from '@loomtiq/db';
import { discoverSchemas, findForeignTableWrites, scanWorkspace, type SchemaTables } from '../src';

// resolve() keeps the fixture paths absolute on Windows as well as POSIX.
const root = resolve(sep, 'modules', 'org');
const schemaFile = join(root, 'infra', 'schema.ts');

const schemas: SchemaTables[] = [{ moduleRoot: root, schemaFile, tables: ['organisation'] }];

describe('module table writes', () => {
  it('allows a write in the module infra repository', () => {
    const violations = findForeignTableWrites({
      schemas,
      packageEntries: new Map(),
      files: [
        {
          path: join(root, 'infra', 'repository.ts'),
          source:
            "import { organisation } from './schema';\nexport const save = (tx: { insert: (t: unknown) => void }) => tx.insert(organisation);\n",
        },
      ],
    });
    expect(violations).toEqual([]);
  });

  it('fails when application code writes a module table', () => {
    const violations = findForeignTableWrites({
      schemas,
      packageEntries: new Map(),
      files: [
        {
          path: join(root, 'application', 'commands.ts'),
          source:
            "import { organisation as organisationTable } from '../infra/schema';\nexport const save = (tx: { update: (t: unknown) => void }) => tx.update(organisationTable);\n",
        },
      ],
    });
    expect(violations).toEqual([
      {
        file: join(root, 'application', 'commands.ts'),
        table: 'organisationTable',
        moduleRoot: root,
      },
    ]);
  });

  it('ignores fixtures and unrelated update calls', () => {
    const violations = findForeignTableWrites({
      schemas,
      packageEntries: new Map(),
      files: [
        {
          path: join(root, 'tests', 'integration', 'organisation.spec.ts'),
          source:
            "import { organisation } from '../../infra/schema';\nexport const seed = (tx: { insert: (t: unknown) => void }) => tx.insert(organisation);\n",
        },
        {
          path: join(root, 'application', 'hash.ts'),
          source:
            "import { organisation } from '../infra/schema';\nexport const digest = (hash: { update: (v: string) => void }) => hash.update('organisation');\n",
        },
      ],
    });
    expect(violations).toEqual([]);
  });

  it('allows only the audit framework to append its own entry', () => {
    const moduleRoot = resolve(sep, 'platform', 'audit');
    const schemaFile = join(moduleRoot, 'infra', 'schema.ts');
    const writer = join(moduleRoot, 'src', 'application', 'append-audit.ts');
    const other = join(moduleRoot, 'src', 'application', 'other.ts');
    const source =
      "import { auditEntry } from '../../infra/schema';\nexport const save = (tx: { insert: (t: unknown) => void }) => tx.insert(auditEntry);\n";
    const violations = findForeignTableWrites({
      schemas: [{ moduleRoot, schemaFile, tables: ['auditEntry'] }],
      packageEntries: new Map(),
      files: [
        { path: writer, source },
        { path: other, source },
      ],
    });
    expect(violations.map((item) => item.file)).toEqual([other]);
  });

  it('#1690 TC3 #1719 TC4 finds no production write outside a module repository', () => {
    expect(scanWorkspace(findWorkspaceRoot())).toEqual([]);
  });
});

describe('tables declared outside infra/schema.ts', () => {
  const TWO_FILE_CONFIG =
    "export default defineConfig({ schema: ['./schema.ts', './order-schema.ts'], out: './migrations' });\n";
  const ORDER_SCHEMA = "export const productionOrder = production.table('production_order', {});\n";
  const PACKAGE_PATHS = JSON.stringify({
    compilerOptions: { paths: { '@loomtiq/production': ['production/index.ts'] } },
  });
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'write-path-check-'));
    addFile('tsconfig.base.json', PACKAGE_PATHS);
    addFile('production/infra/drizzle.config.ts', TWO_FILE_CONFIG);
    addFile('production/infra/schema.ts', "export const line = production.table('line', {});\n");
    addFile('production/infra/order-schema.ts', ORDER_SCHEMA);
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  function addFile(path: string, source: string): string {
    const file = join(workspace, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
    return file;
  }

  function orderWriter(schemaImport: string): string {
    return `import { productionOrder } from '${schemaImport}';\nexport const save = (tx: Tx) => tx.insert(productionOrder);\n`;
  }

  it('#1690 TC1 reports a write to the table from another module', () => {
    const file = addFile(
      'shipping/infra/repository.ts',
      orderWriter('../../production/infra/order-schema'),
    );

    expect(scanWorkspace(workspace)).toEqual([
      { file, table: 'productionOrder', moduleRoot: join(workspace, 'production') },
    ]);
  });

  it('#1690 TC1 reports a write to the table through a schema file that re-exports it', () => {
    addFile(
      'production/infra/schema.ts',
      "export const line = production.table('line', {});\nexport { productionOrder } from './order-schema';\n",
    );
    const file = addFile(
      'shipping/infra/repository.ts',
      orderWriter('../../production/infra/schema'),
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it('#1690 TC2 allows a write to the table from its own module infra', () => {
    addFile('production/infra/order-repository.ts', orderWriter('./order-schema'));

    expect(scanWorkspace(workspace)).toEqual([]);
  });

  it('#1690 TC4 ignores an infra file that the drizzle config does not list', () => {
    addFile('production/infra/schema-checks.ts', 'export const checkInList = () => sql``;\n');

    const schemaFiles = discoverSchemas(workspace).map((schema) => schema.schemaFile);

    expect(schemaFiles).toEqual([
      join(workspace, 'production', 'infra', 'schema.ts'),
      join(workspace, 'production', 'infra', 'order-schema.ts'),
    ]);
  });

  it('#1690 reports a schema file that writes a table of another module', () => {
    addFile(
      'shipping/infra/drizzle.config.ts',
      "export default defineConfig({ schema: './schema.ts' });\n",
    );
    const file = addFile(
      'shipping/infra/schema.ts',
      `export const parcel = shipping.table('parcel', {});\n${orderWriter('../../production/infra/order-schema')}`,
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it.each([
    ['an import without names', "import 'reflect-metadata';"],
    ['a comment that says import', "// The module's import of orders."],
  ])('#1719 TC1 reports a write when %s stands before the schema import', (_case, line) => {
    const file = addFile(
      'shipping/infra/repository.ts',
      `${line}\n${orderWriter('../../production/infra/order-schema')}`,
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it('#1719 TC1 reports a write when a template string above the import holds a comment mark', () => {
    const file = addFile(
      'shipping/infra/repository.ts',
      `const sources = \`src/**\`;\n${orderWriter('../../production/infra/order-schema')}/* Saves an order. */\n`,
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it('#1719 TC1 reports a write when names are imported beside a default', () => {
    const file = addFile(
      'shipping/infra/repository.ts',
      "import defaults, { productionOrder } from '../../production/infra/order-schema';\nexport const save = (tx: Tx) => tx.insert(productionOrder);\n",
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it.each(['@loomtiq/production', '../../production', '../../production/infra/order-schema.js'])(
    '#1719 TC2 reports a write to a table imported from %s',
    (schemaImport) => {
      addFile('production/index.ts', "export * from './infra';\n");
      addFile('production/infra/index.ts', "export { productionOrder } from './order-schema';\n");
      const file = addFile('shipping/infra/repository.ts', orderWriter(schemaImport));

      expect(scanWorkspace(workspace)).toEqual([
        { file, table: 'productionOrder', moduleRoot: join(workspace, 'production') },
      ]);
    },
  );

  it('#1719 TC2 reports a write to a table that an index.ts exports under another name', () => {
    addFile(
      'production/index.ts',
      "export { productionOrder as order } from './infra/order-schema';\n",
    );
    const file = addFile(
      'shipping/infra/repository.ts',
      "import * as production from '@loomtiq/production';\nexport const save = (tx: Tx) => tx.insert(production.order);\n",
    );

    expect(scanWorkspace(workspace)).toEqual([
      { file, table: 'order', moduleRoot: join(workspace, 'production') },
    ]);
  });

  it('#1719 TC2 reports a write to a table that a module re-exports from its own schema file', () => {
    addFile(
      'shipping/infra/schema.ts',
      "export const parcel = shipping.table('parcel', {});\nexport { productionOrder } from '../../production/infra/order-schema';\n",
    );
    addFile(
      'shipping/infra/drizzle.config.ts',
      "export default defineConfig({ schema: './schema.ts' });\n",
    );
    const file = addFile('shipping/infra/repository.ts', orderWriter('./schema'));

    expect(scanWorkspace(workspace)).toEqual([
      { file, table: 'productionOrder', moduleRoot: join(workspace, 'production') },
    ]);
  });

  it('#1719 TC2 reports a write to a table that a schema file imports and then exports', () => {
    addFile(
      'production/infra/schema.ts',
      "import { productionOrder } from './order-schema';\nexport const line = production.table('line', {});\nexport { productionOrder };\n",
    );
    const file = addFile(
      'shipping/infra/repository.ts',
      orderWriter('../../production/infra/schema'),
    );

    expect(scanWorkspace(workspace).map((violation) => violation.file)).toEqual([file]);
  });

  it('#1719 TC3 reads the schema setting and not an old one left in a comment', () => {
    addFile(
      'production/infra/drizzle.config.ts',
      `// schema: './schema.ts',\n/* schema: './schema.ts', */\n${TWO_FILE_CONFIG}`,
    );

    expect(discoverSchemas(workspace).map((schema) => schema.schemaFile)).toEqual([
      join(workspace, 'production', 'infra', 'schema.ts'),
      join(workspace, 'production', 'infra', 'order-schema.ts'),
    ]);
  });

  it.each([
    'schemaFiles',
    "['./schema.ts', ORDER_SCHEMA]",
    "['./schema.ts', ...orderSchemas]",
    "['./schema.ts'].concat(orderSchemas)",
  ])('#1690 #1719 TC3 refuses a drizzle config whose schema setting is %s', (setting) => {
    const config = addFile(
      'production/infra/drizzle.config.ts',
      `export default defineConfig({ schema: ${setting} });\n`,
    );

    expect(() => discoverSchemas(workspace)).toThrow(config);
  });

  it('#1690 refuses a module schema without a drizzle config', () => {
    const schema = addFile(
      'shipping/infra/schema.ts',
      "export const parcel = shipping.table('parcel', {});\n",
    );

    expect(() => discoverSchemas(workspace)).toThrow(schema);
  });
});
