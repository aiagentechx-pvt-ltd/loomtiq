import { ESLint } from 'eslint';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function findWorkspaceRoot(): string {
  let dir = process.cwd();
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(dir, 'nx.json'))) {
      return dir;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error('nx.json was not found from the test working directory');
}

function lintOutput(result: ESLint.LintResult | undefined): { status: number; output: string } {
  if (!result) {
    return { status: 1, output: 'ESLint returned no result' };
  }
  const output = result.messages
    .map((message) => `${message.ruleId ?? 'fatal'}: ${message.message}`)
    .join('\n');
  const status = result.errorCount + result.fatalErrorCount > 0 ? 1 : 0;
  return { status, output };
}

describe('module boundaries', () => {
  const workspaceRoot = findWorkspaceRoot();
  const eslint = new ESLint({
    cwd: workspaceRoot,
    ignore: false,
  });

  async function lintText(
    relativePath: string,
    code: string,
  ): Promise<{ status: number; output: string }> {
    const [result] = await eslint.lintText(code, {
      filePath: resolve(workspaceRoot, relativePath),
    });
    return lintOutput(result);
  }

  // First lint pays for config load; keep it out of the 5s per-test budget.
  beforeAll(async () => {
    await lintText('products/loomtiq/apps/api/src/warmup.sample.ts', 'export const warmup = 1;\n');
  }, 60_000);

  it('fails lint when the api imports a module file instead of its index', async () => {
    const result = await lintText(
      'products/loomtiq/apps/api/src/forbidden-import.sample.ts',
      "import { moduleName } from '../../../../../core/master-data/domain/name';\nexport const value = moduleName;\n",
    );
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/relative or absolute path|enforce-module-boundaries/i);
  });

  it('fails lint when a platform project imports a product module', async () => {
    const result = await lintText(
      'tools/workspace-plugin/src/forbidden-product-import.sample.ts',
      "import { moduleName } from '@loomtiq/master-data';\nexport const value = moduleName;\n",
    );
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/product:platform|only depend on libs/i);
  });

  it('fails lint when a platform file imports a core module', async () => {
    // platform-ai has no core dependents, so the failure is the tier rule, not a cycle.
    const result = await lintText(
      'platform/ai/src/x.sample.ts',
      "import { moduleName } from '@loomtiq/org';\nexport const value = moduleName;\n",
    );
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/only depend on libs|tier:platform/i);
    expect(result.output).not.toMatch(/Circular dependency/i);
  });

  it('fails lint when a core file imports from the product', async () => {
    const result = await lintText(
      'core/org/application/x.sample.ts',
      "import { env } from '../../../products/loomtiq/apps/api/src/env';\nexport const value = env;\n",
    );
    expect(result.status).not.toBe(0);
  });

  it('allows a product file to import a core module through its package', async () => {
    const result = await lintText(
      'products/loomtiq/apps/api/src/x.sample.ts',
      "import { moduleName } from '@loomtiq/org';\nexport const value = moduleName;\n",
    );
    expect(result.output).not.toMatch(/enforce-module-boundaries|only depend on libs/i);
  });

  it('keeps the entitlements test entry out of production code and allows it in tests', async () => {
    const code =
      "import { setEntitlementForTest } from '@loomtiq/entitlements/testing';\nexport const value = setEntitlementForTest;\n";
    const production = await lintText('core/access/application/forbidden-testing.sample.ts', code);
    expect(production.status).not.toBe(0);
    expect(production.output).toMatch(/Import it only from tests/);

    const test = await lintText('core/access/tests/allowed-testing.sample.ts', code);
    expect(test.output).not.toMatch(/Import it only from tests|public index\.ts/);
  });

  it('F02 TC5 fails lint when a web-tagged file imports @loomtiq/mobile-kit', async () => {
    const result = await lintText(
      'platform/ui/src/forbidden-mobile-kit.sample.ts',
      "import { platformLibraryName } from '@loomtiq/mobile-kit';\nexport const value = platformLibraryName;\n",
    );
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/runtime:mobile|only depend on libs/i);
  });

  it('F02 TC5 fails lint when a universal-tagged file imports @loomtiq/mobile-kit', async () => {
    const result = await lintText(
      'platform/decimal/src/forbidden-mobile-kit.sample.ts',
      "import { platformLibraryName } from '@loomtiq/mobile-kit';\nexport const value = platformLibraryName;\n",
    );
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/runtime:mobile|only depend on libs/i);
  });

  it('F03 TC1 an app file importing @loomtiq/ui or @loomtiq/db fails lint', async () => {
    const ui = await lintText(
      'products/loomtiq/apps/mobile/src/forbidden-ui.sample.ts',
      "import { en } from '@loomtiq/ui';\nexport const value = en;\n",
    );
    expect(ui.status).not.toBe(0);
    expect(ui.output).toMatch(/runtime:web|only depend on libs/i);

    const db = await lintText(
      'products/loomtiq/apps/mobile/src/forbidden-db.sample.ts',
      "import { uuidv7 } from '@loomtiq/db';\nexport const value = uuidv7;\n",
    );
    expect(db.status).not.toBe(0);
    expect(db.output).toMatch(/runtime:server|only depend on libs/i);
  });

  it('F03 TC2 importing @loomtiq/contracts lints clean', async () => {
    const result = await lintText(
      'products/loomtiq/apps/mobile/src/allowed-contracts.sample.ts',
      "import { workingContextSchema } from '@loomtiq/contracts';\nexport const value = workingContextSchema;\n",
    );
    expect(result.status).toBe(0);
  });

  it('fails lint on raw SQL outside an escape hatch and allows the health hatch', async () => {
    const forbidden = await lintText(
      'products/loomtiq/apps/api/src/forbidden-sql.sample.ts',
      "export const rows = (client: { query: (sql: string) => Promise<unknown> }) =>\n  client.query('SELECT * FROM master_data.company');\n",
    );
    expect(forbidden.status).not.toBe(0);
    expect(forbidden.output).toMatch(/Raw SQL is not allowed/);

    const healthPath = 'platform/db/src/ping.sql-escape.ts';
    const allowed = await lintText(
      healthPath,
      readFileSync(resolve(workspaceRoot, healthPath), 'utf8'),
    );
    expect(allowed.status).toBe(0);
  });
});
