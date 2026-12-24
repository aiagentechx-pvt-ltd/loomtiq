import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  createDatabase,
  createPool,
  discoverModules,
  findWorkspaceRoot,
  migrate,
  readSessionSetting,
  uuidv7,
  type AppDatabase,
} from '@loomtiq/db';
import type { Pool } from 'pg';
import {
  assertRlsCoverage,
  requireScopedRow,
  RlsCoverageError,
  rowLevelSecuritySql,
  ScopedRecordNotFoundError,
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '../../src';
import {
  lotById,
  lotNameAsOwner,
  lotNames,
  lotNamesOfOnePlan,
  materialNames,
  moveLot,
  deleteLot,
  dropUnprotectedTables,
  insertLot,
  postgresCode,
  recreateDatabase,
  renameLot,
  seedScopeRows,
  upsertLot,
  warehouseNames,
} from '../probes.sql-escape';

const execFileAsync = promisify(execFile);
const MAINTENANCE_URL =
  process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const TEST_DATABASE = 'loomtiq_rls_test';

const tenantA = uuidv7();
const tenantB = uuidv7();
const company1 = uuidv7();
const company2 = uuidv7();
const company9 = uuidv7();
const branch1 = uuidv7();
const branch2 = uuidv7();
const branch3 = uuidv7();
const branch9 = uuidv7();
const userA = uuidv7();
const userB = uuidv7();
const lotA1 = uuidv7();
const lotA2 = uuidv7();
const lotA3 = uuidv7();
const lotB9 = uuidv7();

const branches = [
  { id: branch1, tenantId: tenantA, companyId: company1 },
  { id: branch2, tenantId: tenantA, companyId: company1 },
  { id: branch3, tenantId: tenantA, companyId: company2 },
  { id: branch9, tenantId: tenantB, companyId: company9 },
];
const companies = [
  { id: company1, tenantId: tenantA },
  { id: company2, tenantId: tenantA },
  { id: company9, tenantId: tenantB },
];

function databaseUrl(base: string, database: string, username?: string, password?: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  if (username) {
    url.username = username;
  }
  if (password) {
    url.password = password;
  }
  return url.toString();
}

/** In-memory stand-in for the org module reading org.branch.company_id. Not the production adapter. */
function fixtureScopeResolver(): ScopeResolver {
  return {
    async resolve(auth) {
      const tenantBranches = branches.filter((branch) => branch.tenantId === auth.tenantId);
      const tenantCompanies = companies.filter((company) => company.tenantId === auth.tenantId);
      const assignment = auth.assignment;
      if (assignment.level === 'branch') {
        const branch = tenantBranches.find((item) => item.id === assignment.branchId);
        if (!branch) {
          return { branchIds: [], companyIds: [] };
        }
        return { branchIds: [branch.id], companyIds: [branch.companyId] };
      }
      if (assignment.level === 'company') {
        const companyId = assignment.companyId;
        return {
          branchIds: tenantBranches
            .filter((branch) => branch.companyId === companyId)
            .map((branch) => branch.id),
          companyIds: tenantCompanies.some((company) => company.id === companyId)
            ? [companyId]
            : [],
        };
      }
      if (assignment.level === 'corporate') {
        return {
          branchIds: tenantBranches.map((branch) => branch.id),
          companyIds: tenantCompanies.map((company) => company.id),
        };
      }
      // No org units here: a unit assignment, like any level not named above, sees nothing.
      return { branchIds: [], companyIds: [] };
    },
  };
}

function asBranch(branchId: string, tenantId = tenantA, userId = userA): VerifiedAuthContext {
  return { tenantId, userId, assignment: { level: 'branch', branchId } };
}

function asCompany(companyId: string): VerifiedAuthContext {
  return { tenantId: tenantA, userId: userA, assignment: { level: 'company', companyId } };
}

function asHead(tenantId: string, userId: string): VerifiedAuthContext {
  return { tenantId, userId, assignment: { level: 'corporate' } };
}

function migrationSql(): string {
  const parts = [
    `create table "rls_probe"."lot" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null,
  "branch_id" uuid not null,
  "name" text not null
);`,
    ...splitPolicy(rowLevelSecuritySql({ schema: 'rls_probe', table: 'lot', ownership: 'branch' })),
    `create table "rls_probe"."warehouse" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null,
  "company_id" uuid not null,
  "name" text not null
);`,
    ...splitPolicy(
      rowLevelSecuritySql({ schema: 'rls_probe', table: 'warehouse', ownership: 'company' }),
    ),
    `create table "rls_probe"."material" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null,
  "name" text not null
);`,
    ...splitPolicy(
      rowLevelSecuritySql({ schema: 'rls_probe', table: 'material', ownership: 'tenant' }),
    ),
    `create table "rls_probe"."leaked" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null,
  "name" text not null
);`,
    `create table "rls_probe"."unforced" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null
);`,
    `alter table "rls_probe"."unforced" enable row level security;`,
    `create policy "tenant_isolation" on "rls_probe"."unforced"
  as permissive for all to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);`,
    `create table "rls_probe"."wide_open" (
  "id" uuid primary key not null,
  "tenant_id" uuid not null
);`,
    `alter table "rls_probe"."wide_open" enable row level security;`,
    `alter table "rls_probe"."wide_open" force row level security;`,
    `create policy "see_all" on "rls_probe"."wide_open"
  as permissive for all to public
  using (true)
  with check (true);`,
  ];
  return parts.join('\n--> statement-breakpoint\n');
}

function splitPolicy(sqlText: string): string[] {
  return sqlText.split('\n--> statement-breakpoint\n');
}

function writeFixture(root: string): void {
  const folder = join(root, 'rls-probe', 'infra');
  mkdirSync(join(folder, 'migrations', 'meta'), { recursive: true });
  writeFileSync(
    join(folder, 'migration.json'),
    JSON.stringify({ module: 'rls-probe', schema: 'rls_probe' }),
  );
  writeFileSync(
    join(folder, 'migrations', 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: [
        { idx: 0, version: '7', when: 1_700_000_000_000, tag: '0000_scope', breakpoints: true },
      ],
    }),
  );
  writeFileSync(join(folder, 'migrations', '0000_scope.sql'), `${migrationSql()}\n`);
}

describe('row level security', () => {
  const migrationUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq', 'loomtiq');
  const appUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq_app', 'loomtiq_app');
  const resolver = fixtureScopeResolver();
  let db!: AppDatabase;
  let pool: Pool | undefined;
  let fixtureRoot = '';

  beforeAll(async () => {
    await recreateDatabase(MAINTENANCE_URL, TEST_DATABASE);
    fixtureRoot = mkdtempSync(join(tmpdir(), 'loomtiq-rls-'));
    writeFixture(fixtureRoot);
    await migrate({
      migrationUrl,
      appUrl,
      modules: discoverModules(fixtureRoot),
      check: false,
    });
    await seedScopeRows(migrationUrl, {
      lots: [
        { id: lotA1, tenantId: tenantA, branchId: branch1, name: 'a1' },
        { id: lotA2, tenantId: tenantA, branchId: branch2, name: 'a2' },
        { id: lotA3, tenantId: tenantA, branchId: branch3, name: 'a3' },
        { id: lotB9, tenantId: tenantB, branchId: branch9, name: 'b9' },
      ],
      warehouses: [
        { id: uuidv7(), tenantId: tenantA, companyId: company1, name: 's1' },
        { id: uuidv7(), tenantId: tenantA, companyId: company2, name: 's2' },
        { id: uuidv7(), tenantId: tenantB, companyId: company9, name: 's9' },
      ],
      materials: [
        { id: uuidv7(), tenantId: tenantA, name: 'tenant-a' },
        { id: uuidv7(), tenantId: tenantB, name: 'tenant-b' },
      ],
    });
    pool = createPool(appUrl, 4);
    db = createDatabase(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('blocks another branch and another tenant, and reports the read as not-found', async () => {
    await withScopedTransaction(db, asBranch(branch1), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['a1']);
      expect(await warehouseNames(tx)).toEqual(['s1']);
      expect(await materialNames(tx)).toEqual(['tenant-a']);
      const otherBranch = await lotById(tx, lotA2);
      const otherTenant = await lotById(tx, lotB9);
      expect(otherBranch).toBeUndefined();
      expect(otherTenant).toBeUndefined();
      expect(() => requireScopedRow(otherBranch)).toThrow(ScopedRecordNotFoundError);
      expect(() => requireScopedRow(otherTenant)).toThrow(ScopedRecordNotFoundError);
      expect(await renameLot(tx, lotA2, 'hacked')).toBe(0);
      expect(await deleteLot(tx, lotB9)).toBe(0);
      await expect(
        insertLot(tx, { id: uuidv7(), tenantId: tenantA, branchId: branch2, name: 'smuggled' }),
      ).rejects.toSatisfy((error: unknown) => postgresCode(error) === '42501');
    });
    expect(await lotNameAsOwner(migrationUrl, lotA2)).toBe('a2');
    expect(await lotNameAsOwner(migrationUrl, lotB9)).toBe('b9');

    const created = uuidv7();
    await withScopedTransaction(db, asBranch(branch1), resolver, async (tx) => {
      await insertLot(tx, { id: created, tenantId: tenantA, branchId: branch1, name: 'a1-new' });
      expect(requireScopedRow(await lotById(tx, lotA1)).name).toBe('a1');
    });
    await withScopedTransaction(db, asBranch(branch2), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['a2']);
      const hidden = await lotById(tx, created);
      expect(hidden).toBeUndefined();
      expect(() => requireScopedRow(hidden)).toThrow(ScopedRecordNotFoundError);
    });
    await withScopedTransaction(db, asBranch(branch1), resolver, async (tx) => {
      expect(await deleteLot(tx, created)).toBe(1);
    });

    await withScopedTransaction(db, asCompany(company1), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['a1', 'a2']);
      expect(await warehouseNames(tx)).toEqual(['s1']);
    });
    await withScopedTransaction(db, asCompany(company2), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['a3']);
      expect(await warehouseNames(tx)).toEqual(['s2']);
      expect(await materialNames(tx)).toEqual(['tenant-a']);
    });
    await withScopedTransaction(db, asHead(tenantA, userA), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['a1', 'a2', 'a3']);
      expect(await warehouseNames(tx)).toEqual(['s1', 's2']);
      expect(await materialNames(tx)).toEqual(['tenant-a']);
      const hidden = await lotById(tx, lotB9);
      expect(hidden).toBeUndefined();
      expect(() => requireScopedRow(hidden)).toThrow(ScopedRecordNotFoundError);
    });
    await withScopedTransaction(db, asHead(tenantB, userB), resolver, async (tx) => {
      expect(await lotNames(tx)).toEqual(['b9']);
      expect(await warehouseNames(tx)).toEqual(['s9']);
      expect(await materialNames(tx)).toEqual(['tenant-b']);
    });
  });

  it('matches nothing when the session is unset, empty, or the branch list is another tenant', async () => {
    const barePool = createPool(appUrl, 1);
    const bare = createDatabase(barePool);
    try {
      expect(await lotNames(bare)).toEqual([]);
      expect(await materialNames(bare)).toEqual([]);
      await expect(
        insertLot(bare, {
          id: uuidv7(),
          tenantId: tenantA,
          branchId: branch1,
          name: 'no-context',
        }),
      ).rejects.toSatisfy((error: unknown) => postgresCode(error) === '42501');
    } finally {
      await barePool.end();
    }

    await withScopedTransaction(
      db,
      asBranch(branch1),
      {
        async resolve() {
          return { branchIds: [], companyIds: [] };
        },
      },
      async (tx) => {
        expect(await lotNames(tx)).toEqual([]);
        expect(await warehouseNames(tx)).toEqual([]);
        expect(await materialNames(tx)).toEqual(['tenant-a']);
      },
    );

    await withScopedTransaction(
      db,
      asHead(tenantA, userA),
      {
        async resolve() {
          return { branchIds: [branch9], companyIds: [company9] };
        },
      },
      async (tx) => {
        expect(await lotNames(tx)).toEqual([]);
        expect(await materialNames(tx)).toEqual(['tenant-a']);
        expect(await warehouseNames(tx)).toEqual([]);
      },
    );
  });

  it('does not leak session context across transactions or pooled connections', async () => {
    const singlePool = createPool(appUrl, 1);
    const sameConnection = createDatabase(singlePool);
    try {
      await withScopedTransaction(sameConnection, asHead(tenantA, userA), resolver, async (tx) => {
        expect(await readSessionSetting(tx, 'app.tenant_id')).toBe(tenantA);
        expect(await lotNames(tx)).toEqual(['a1', 'a2', 'a3']);
      });
      expect(await readSessionSetting(sameConnection, 'app.tenant_id')).toBe('');
      expect(await readSessionSetting(sameConnection, 'app.branch_ids')).toBe('');
      expect(await readSessionSetting(sameConnection, 'app.company_ids')).toBe('');
      expect(await readSessionSetting(sameConnection, 'app.user_id')).toBe('');
      expect(await lotNames(sameConnection)).toEqual([]);

      await expect(
        withScopedTransaction(sameConnection, asHead(tenantB, userB), resolver, async (tx) => {
          expect(await lotNames(tx)).toEqual(['b9']);
          throw new Error('roll back');
        }),
      ).rejects.toThrow('roll back');
      expect(await readSessionSetting(sameConnection, 'app.tenant_id')).toBe('');
      expect(await lotNames(sameConnection)).toEqual([]);
    } finally {
      await singlePool.end();
    }

    const parallelPool = createPool(appUrl, 2);
    const parallel = createDatabase(parallelPool);
    try {
      const [fromA, fromB] = await Promise.all([
        withScopedTransaction(parallel, asBranch(branch1), resolver, (tx) => lotNames(tx)),
        withScopedTransaction(parallel, asHead(tenantB, userB), resolver, (tx) => lotNames(tx)),
      ]);
      expect(fromA).toEqual(['a1']);
      expect(fromB).toEqual(['b9']);
      expect(await lotNames(parallel)).toEqual([]);
    } finally {
      await parallelPool.end();
    }
  });

  it('#531 TC2 one plan kept for many runs follows the scope of each run', async () => {
    const seen = await lotNamesOfOnePlan(appUrl, [
      [{ tenantId: tenantA, branchIds: [branch1] }],
      [{ tenantId: tenantB, branchIds: [branch9] }],
      [
        { tenantId: tenantA, branchIds: [branch2] },
        { tenantId: tenantA, branchIds: [branch2, branch3] },
        { tenantId: tenantA, branchIds: [] },
        { tenantId: tenantA, branchIds: [branch9] },
      ],
    ]);

    expect(seen).toEqual([['a1'], ['b9'], ['a2'], ['a2', 'a3'], [], []]);
  });

  it('#531 TC3 a change to a lot of another branch changes nothing', async () => {
    await withScopedTransaction(db, asBranch(branch1), resolver, async (tx) => {
      expect(await renameLot(tx, lotA1, 'a1')).toBe(1);
      expect(await renameLot(tx, lotA2, 'taken')).toBe(0);
    });
    expect(await lotNameAsOwner(migrationUrl, lotA2)).toBe('a2');
  });

  it.each<[string, (tx: AppDatabase) => Promise<unknown>]>([
    [
      'an insert that would overwrite a lot of another branch',
      (tx) => upsertLot(tx, { id: lotA2, tenantId: tenantA, branchId: branch1, name: 'taken' }),
    ],
    ['a move of a lot to another branch', (tx) => moveLot(tx, lotA1, branch2)],
  ])('#531 TC3 %s is refused', async (_write, write) => {
    await expect(withScopedTransaction(db, asBranch(branch1), resolver, write)).rejects.toSatisfy(
      (error: unknown) => postgresCode(error) === '42501',
    );
    expect(await lotNameAsOwner(migrationUrl, lotA2)).toBe('a2');
  });

  it('ignores request-supplied tenant, company, and branch values', async () => {
    let seen: VerifiedAuthContext | undefined;
    const recording: ScopeResolver = {
      async resolve(auth) {
        seen = auth;
        return resolver.resolve(auth);
      },
    };
    await withScopedTransaction(
      db,
      asBranch(branch1),
      recording,
      async (tx) => {
        expect(await readSessionSetting(tx, 'app.tenant_id')).toBe(tenantA);
        expect(await readSessionSetting(tx, 'app.user_id')).toBe(userA);
        expect(await readSessionSetting(tx, 'app.branch_ids')).toBe(branch1);
        expect(await readSessionSetting(tx, 'app.company_ids')).toBe(company1);
        expect(await lotNames(tx)).toEqual(['a1']);
      },
      {
        tenantId: tenantB,
        tenant_id: tenantB,
        companyId: company9,
        companyIds: [company9],
        branchId: branch9,
        branchIds: [branch9],
        userId: userB,
      },
    );
    expect(seen).toEqual(asBranch(branch1));
  });

  it('fails the coverage check on a table without a tenant policy, then passes', async () => {
    await expect(assertRlsCoverage(migrationUrl, ['rls_probe'])).rejects.toBeInstanceOf(
      RlsCoverageError,
    );
    try {
      await assertRlsCoverage(migrationUrl, ['rls_probe']);
    } catch (error) {
      expect(error).toBeInstanceOf(RlsCoverageError);
      const message = error instanceof Error ? error.message : '';
      expect(message).toMatch(/rls_probe\.leaked:.*no policy/);
      expect(message).toMatch(/rls_probe\.unforced:.*not forced/);
      expect(message).toMatch(/rls_probe\.wide_open:.*no tenant policy/);
      expect(message).not.toContain('schema_migration');
    }

    const failed = await runCli(fixtureRoot, migrationUrl);
    expect(failed.code).toBe(1);
    expect(failed.stderr).toMatch(/rls_probe\.leaked/);

    await dropUnprotectedTables(migrationUrl);
    await expect(assertRlsCoverage(migrationUrl, ['rls_probe'])).resolves.toEqual({
      schemas: 1,
      tables: 3,
    });
    await expect(assertRlsCoverage(migrationUrl, ['missing_schema'])).rejects.toThrow(
      /Schema not found: missing_schema/,
    );

    const passed = await runCli(fixtureRoot, migrationUrl);
    expect(passed.code).toBe(0);
    expect(passed.stdout).toContain('Row-level security covers 3 table(s) in 1 schema(s).');
  });
});

async function runCli(
  root: string,
  migrationUrl: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const rootDir = findWorkspaceRoot();
  const register = join(rootDir, 'platform/tenancy/register-db.cjs');
  const cli = join(rootDir, 'platform/tenancy/dist/rls-check-cli.js');
  const env = { ...process.env, MIGRATION_DATABASE_URL: migrationUrl };
  try {
    const result = await execFileAsync(process.execPath, ['-r', register, cli, '--root', root], {
      env,
    });
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof failed.code === 'number' ? failed.code : 1,
      stdout: failed.stdout ?? '',
      stderr: failed.stderr ?? '',
    };
  }
}
