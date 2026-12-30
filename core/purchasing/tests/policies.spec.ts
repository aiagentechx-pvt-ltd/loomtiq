import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import * as claimSchema from '../infra/claim-schema';
import * as declaredPackageSchema from '../infra/declared-package-schema';
import * as gatePassSchema from '../infra/gate-pass-schema';
import * as lineProgressSchema from '../infra/line-progress-schema';
import { partyScopes } from '../infra/party-scope';
import { partyScopeSql } from '../infra/party-scope.sql-escape';
import * as receivedUnitSchema from '../infra/received-unit-schema';
import * as schema from '../infra/schema';
import * as unloadingSchema from '../infra/unloading-schema';

const folder = join(process.cwd(), 'infra/migrations');
const branchTables = [
  'purchase_order',
  'purchase_order_line',
  'expected_receipt',
  'expected_receipt_line',
  'goods_receipt',
  'goods_receipt_line',
  'goods_receipt_discrepancy',
  'goods_receipt_package_weight',
  'gate_pass',
  'goods_receipt_pallet',
  'goods_receipt_received_unit',
  'goods_receipt_received_unit_attribute',
  'goods_receipt_pallet_closure',
  'goods_receipt_package_issue',
  'expected_receipt_line_closure',
  'expected_receipt_line_progress',
  'supplier_claim',
  'supplier_claim_entry',
  'goods_receipt_claim_replacement',
];

describe('purchasing row level security', () => {
  it('PUR-T02 TC9 embeds the branch policy from platform/tenancy for every table', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of branchTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' }),
      );
    }
  });
});

// The spec's own copy, so a change to the helper's separator fails the drift test instead of following it.
const BREAKPOINT = '\n--> statement-breakpoint\n';
const schemaModules = [
  schema,
  claimSchema,
  declaredPackageSchema,
  gatePassSchema,
  lineProgressSchema,
  receivedUnitSchema,
  unloadingSchema,
] as const;

function declaredTableNames(): string[] {
  return schemaModules
    .flatMap((module) => Object.values(module))
    .filter((value): value is PgTable => is(value, PgTable))
    .map((table) => getTableConfig(table).name);
}

/** Every table any file under infra declares with `purchasing.table(`, so a schema module nobody listed still counts. */
function tablesDeclaredUnderInfra(): string[] {
  return readdirSync(join(process.cwd(), 'infra'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) => {
      const text = readFileSync(join(process.cwd(), 'infra', file), 'utf8');
      return [...text.matchAll(/purchasing\s*\.table\(\s*'([a-z_0-9]+)'/g)].map(
        (match) => match[1],
      );
    })
    .filter((name): name is string => name !== undefined);
}

/** The party-scope migrations in order, comments dropped, joined as the helper joins its statements. */
function migrationBody(): string {
  const names = readdirSync(folder)
    .filter((file) => file.endsWith('_party_scope.sql'))
    .sort();
  if (names.length === 0) {
    throw new Error('infra/migrations has no party_scope migration.');
  }
  return names
    .map((name) =>
      readFileSync(join(folder, name), 'utf8')
        .split('\n')
        .filter((line) => !line.startsWith('-- '))
        .join('\n')
        .trim(),
    )
    .join(BREAKPOINT);
}

describe('purchasing party scope', () => {
  it('PUR-FA02 TC5 the four received-unit tables carry the branch policy and the closed party scope', () => {
    const receivedUnitTables = [
      'goods_receipt_pallet',
      'goods_receipt_received_unit',
      'goods_receipt_received_unit_attribute',
      'goods_receipt_pallet_closure',
    ];
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of receivedUnitTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' }),
      );
      expect(partyScopes).toContainEqual({ table, kind: 'closed' });
      expect(sql).toContain(partyScopeSql({ table, kind: 'closed' }));
    }
  });

  it('SUP-U01 TC6 every purchasing table has a party-scope kind and no kind is left over', () => {
    const declared = declaredTableNames().sort();
    const described = partyScopes.map((scope) => scope.table).sort();
    expect(declared.length).toBeGreaterThan(0);
    expect(described).toEqual(declared);
  });

  it('SUP-U01 TC6 no file under infra declares a purchasing table the listed schema modules miss', () => {
    expect(tablesDeclaredUnderInfra().sort()).toEqual(declaredTableNames().sort());
  });

  it('SUP-U01 TC6 a follower names a parent table that has a kind', () => {
    const described = new Set(partyScopes.map((scope) => scope.table));
    for (const scope of partyScopes) {
      if (scope.kind === 'follows') {
        expect(described.has(scope.parent)).toBe(true);
      }
    }
  });

  it('SUP-U01 TC6 the migration text is the helper output for every table', () => {
    const expected = partyScopes.map((scope) => partyScopeSql(scope)).join(BREAKPOINT);
    expect(migrationBody()).toBe(expected);
  });

  it('SUP-U01 TC3 a closed table passes only a session with no supplier on every command', () => {
    const sql = partyScopeSql({ table: 'goods_receipt_discrepancy', kind: 'closed' });
    expect(sql.match(/create policy/g)).toHaveLength(4);
    expect(sql.match(/\(select access\.session_party_id\(\)\) is null/g)).toHaveLength(5);
    expect(sql).not.toContain('supplier_id');
    expect(sql).not.toContain('exists');
  });

  it('SUP-U01 TC3b an order line lets a supplier lock but never change a row', () => {
    const sql = partyScopeSql({
      table: 'purchase_order_line',
      kind: 'follows',
      parent: 'purchase_order',
      foreignKey: 'purchase_order_id',
      supplierWrites: 'lock',
    });
    const update = sql.split(BREAKPOINT).find((statement) => statement.includes('for update'));
    expect(update).toContain('exists (select 1 from "purchasing"."purchase_order"');
    expect(update?.split('with check')[1]).not.toContain('exists');
  });
});
