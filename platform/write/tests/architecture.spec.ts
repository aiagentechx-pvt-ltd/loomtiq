import { join, resolve, sep } from 'node:path';
import { findWorkspaceRoot } from '@loomtiq/db';
import { findForeignTableWrites, scanWorkspace, type SchemaTables } from '../src';

// resolve() keeps the fixture paths absolute on Windows as well as POSIX.
const root = resolve(sep, 'modules', 'org');
const schemaFile = join(root, 'infra', 'schema.ts');

const schemas: SchemaTables[] = [{ moduleRoot: root, schemaFile, tables: ['organisation'] }];

describe('module table writes', () => {
  it('allows a write in the module infra repository', () => {
    const violations = findForeignTableWrites({
      schemas,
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
      files: [
        { path: writer, source },
        { path: other, source },
      ],
    });
    expect(violations.map((item) => item.file)).toEqual([other]);
  });

  it('finds no production write outside a module repository', () => {
    expect(scanWorkspace(findWorkspaceRoot())).toEqual([]);
  });
});
