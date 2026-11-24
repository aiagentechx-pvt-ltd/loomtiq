import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MigrationError } from '../src/errors';
import {
  loadModuleMigrations,
  orderMigrations,
  pendingMigrations,
  type LoadedMigration,
} from '../src/journal';

function migration(schema: string, tag: string, when: number, idx: number): LoadedMigration {
  return {
    moduleName: schema,
    schema,
    ownerRole: `${schema}_owner`,
    tag,
    when,
    idx,
    sql: `-- ${tag}\n`,
    hash: tag,
    statements: [],
  };
}

describe('migration journal', () => {
  it('orders modules by journal timestamp, then schema, then index', () => {
    const ordered = orderMigrations([
      migration('beta', '0000_b', 200, 0),
      migration('alpha', '0001_a', 300, 1),
      migration('alpha', '0000_a', 100, 0),
    ]);
    expect(ordered.map((item) => `${item.schema}:${item.tag}`)).toEqual([
      'alpha:0000_a',
      'beta:0000_b',
      'alpha:0001_a',
    ]);
  });

  it('treats applied rows as a forward-only prefix and rejects an edited file', () => {
    const ordered = orderMigrations([
      migration('alpha', '0000_a', 100, 0),
      migration('alpha', '0001_a', 200, 1),
    ]);
    const pending = pendingMigrations(
      ordered,
      new Map([['alpha', [{ tag: '0000_a', hash: '0000_a' }]]]),
    );
    expect(pending.map((item) => item.tag)).toEqual(['0001_a']);

    expect(() =>
      pendingMigrations(ordered, new Map([['alpha', [{ tag: '0000_a', hash: 'edited' }]]])),
    ).toThrow(/changed after it was applied/);
    expect(() =>
      pendingMigrations(ordered, new Map([['alpha', [{ tag: '0001_a', hash: '0001_a' }]]])),
    ).toThrow(/forward-only/);
  });

  it('loads a drizzle journal from disk', () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-journal-'));
    mkdirSync(join(root, 'meta'));
    writeFileSync(
      join(root, 'meta', '_journal.json'),
      JSON.stringify({
        version: '7',
        dialect: 'postgresql',
        entries: [{ idx: 0, version: '7', when: 10, tag: '0000_init', breakpoints: true }],
      }),
    );
    writeFileSync(join(root, '0000_init.sql'), 'create table "alpha"."widget" ("id" int);\n');
    const loaded = loadModuleMigrations('alpha', 'alpha', root);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.statements[0]).toContain('create table');
    expect(loaded[0]?.ownerRole).toBe('alpha_owner');
  });

  it('rejects a journal that is not drizzle version 7', () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-journal-bad-'));
    mkdirSync(join(root, 'meta'));
    writeFileSync(
      join(root, 'meta', '_journal.json'),
      JSON.stringify({ version: '6', dialect: 'postgresql', entries: [] }),
    );
    expect(() => loadModuleMigrations('alpha', 'alpha', root)).toThrow(MigrationError);
  });
});
