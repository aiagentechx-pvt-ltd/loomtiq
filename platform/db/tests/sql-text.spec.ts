import { MigrationError } from '../src/errors';
import { assertTransactionalSql, hashSql, splitSqlStatements } from '../src/sql-text';

describe('migration SQL', () => {
  it('splits drizzle statement breakpoints and skips comment-only chunks', () => {
    const statements = splitSqlStatements(`
      -- header
      create table "probe"."widget" ("id" uuid primary key);
      --> statement-breakpoint
      -- nothing in this chunk
      --> statement-breakpoint
      alter table "probe"."widget" add constraint widget_id check (true);
    `);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toContain('create table');
    expect(statements[1]).toContain('add constraint');
  });

  it('hashes the file bytes', () => {
    expect(hashSql('select 1;\n')).toHaveLength(64);
    expect(hashSql('select 1;\n')).not.toBe(hashSql('select 1;'));
  });

  it('rejects concurrent indexes and transaction control', () => {
    expect(() =>
      assertTransactionalSql(
        'create index concurrently widget_id on probe.widget (id);',
        'probe/x',
      ),
    ).toThrow(MigrationError);
    expect(() => assertTransactionalSql('commit;', 'probe/x')).toThrow(/transaction control/);
    expect(() =>
      assertTransactionalSql('-- create index concurrently is deferred\nselect 1;', 'probe/x'),
    ).not.toThrow();
  });
});
