import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findWorkspaceRoot } from '../src/env';

const execFileAsync = promisify(execFile);

describe('drizzle-kit', () => {
  it('generates a schema-qualified migration', async () => {
    const root = findWorkspaceRoot();
    const directory = join(root, 'tmp', 'drizzle-kit-spec');
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
    writeSchema(directory);
    // Run the drizzle-kit entry with the current Node binary. Spawning `pnpm`
    // directly fails on Windows, where it is a .cmd shim.
    await execFileAsync(
      process.execPath,
      [drizzleKitBin(root), 'generate', '--config', 'drizzle.config.ts', '--name', 'init'],
      { cwd: directory },
    );
    const sql = readFileSync(join(directory, 'migrations', '0000_init.sql'), 'utf8');
    expect(sql).toContain('CREATE TABLE "demo"."item"');
    rmSync(directory, { recursive: true, force: true });
  }, 20_000);
});

function drizzleKitBin(root: string): string {
  return join(root, 'node_modules', 'drizzle-kit', 'bin.cjs');
}

function writeSchema(directory: string): void {
  writeFileSync(
    join(directory, 'schema.ts'),
    `import { integer, pgSchema } from 'drizzle-orm/pg-core';

const demo = pgSchema('demo');

export const item = demo.table('item', {
  id: integer('id').primaryKey(),
});
`,
  );
  writeFileSync(
    join(directory, 'drizzle.config.ts'),
    `import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './schema.ts',
  out: './migrations',
  schemaFilter: ['demo'],
});
`,
  );
}
