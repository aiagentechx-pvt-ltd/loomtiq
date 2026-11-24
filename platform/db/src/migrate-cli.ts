import { discoverModules } from './discover';
import { findWorkspaceRoot, loadDotEnv } from './env';
import { MigrationError } from './errors';
import { migrate } from './migrate';

export async function runCli(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<void> {
  loadDotEnv();
  const check = argv.includes('--check');
  const rootFlag = argv.indexOf('--root');
  const root = rootFlag === -1 ? findWorkspaceRoot() : argv[rootFlag + 1];
  if (!root) {
    throw new MigrationError('Missing the directory after --root.');
  }
  const migrationUrl = env.MIGRATION_DATABASE_URL;
  const appUrl = env.DATABASE_URL;
  if (!migrationUrl || !appUrl) {
    throw new MigrationError('MIGRATION_DATABASE_URL and DATABASE_URL are required.');
  }
  const result = await migrate({
    migrationUrl,
    appUrl,
    modules: discoverModules(root),
    check,
  });
  if (check) {
    console.log('Migrations are up to date.');
    return;
  }
  console.log(`Applied ${result.applied.length} migration(s).`);
  for (const migration of result.applied) {
    console.log(`  ${migration.schema} ${migration.tag}`);
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /migrate-cli\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  void runCli(process.argv.slice(2), process.env).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
