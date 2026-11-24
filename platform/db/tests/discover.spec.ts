import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverModules } from '../src/discover';
import { findWorkspaceRoot } from '../src/env';

function writeModule(root: string, name: string, schema: string): void {
  const infra = join(root, name, 'infra');
  mkdirSync(join(infra, 'migrations', 'meta'), { recursive: true });
  writeFileSync(join(infra, 'migration.json'), JSON.stringify({ module: name, schema }));
  writeFileSync(
    join(infra, 'migrations', 'meta', '_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries: [] }),
  );
}

describe('discoverModules', () => {
  it('reads infra/migration.json and ignores tmp', () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-discover-'));
    writeModule(root, 'inventory', 'inventory');
    writeModule(join(root, 'tmp'), 'hidden', 'hidden');
    mkdirSync(join(root, 'tmp'), { recursive: true });
    const modules = discoverModules(root);
    expect(modules.map((module) => module.schema)).toEqual(['inventory']);
  });

  it('finds the master-data registration in this workspace', () => {
    const modules = discoverModules(findWorkspaceRoot());
    expect(modules).toContainEqual(
      expect.objectContaining({
        moduleName: 'master-data',
        schema: 'master_data',
        appendOnlyTables: [],
      }),
    );
    expect(modules).toContainEqual(
      expect.objectContaining({
        moduleName: 'audit',
        schema: 'audit',
        appendOnlyTables: ['audit_entry'],
      }),
    );
  });

  it('reads appendOnlyTables and rejects a bad table name', () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-discover-append-'));
    const infra = join(root, 'audit', 'infra');
    mkdirSync(join(infra, 'migrations', 'meta'), { recursive: true });
    writeFileSync(
      join(infra, 'migration.json'),
      JSON.stringify({ module: 'audit', schema: 'audit', appendOnlyTables: ['audit_entry'] }),
    );
    writeFileSync(
      join(infra, 'migrations', 'meta', '_journal.json'),
      JSON.stringify({ version: '7', dialect: 'postgresql', entries: [] }),
    );
    expect(discoverModules(root)[0]?.appendOnlyTables).toEqual(['audit_entry']);

    writeFileSync(
      join(infra, 'migration.json'),
      JSON.stringify({ module: 'audit', schema: 'audit', appendOnlyTables: ['Audit'] }),
    );
    expect(() => discoverModules(root)).toThrow(/appendOnlyTables/);
  });
});
