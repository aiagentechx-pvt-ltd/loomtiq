import { discoverModules, findWorkspaceRoot, loadDotEnv } from '@loomtiq/db';
import { assertRlsCoverage } from './rls-check';

export async function runRlsCheckCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  loadDotEnv();
  const rootFlag = argv.indexOf('--root');
  const root = rootFlag === -1 ? findWorkspaceRoot() : argv[rootFlag + 1];
  if (!root) {
    throw new Error('Missing the directory after --root.');
  }
  const connectionString = env.MIGRATION_DATABASE_URL;
  if (!connectionString) {
    throw new Error('MIGRATION_DATABASE_URL is required.');
  }
  const schemas = discoverModules(root).map((registration) => registration.schema);
  const coverage = await assertRlsCoverage(connectionString, schemas);
  console.log(
    `Row-level security covers ${coverage.tables} table(s) in ${coverage.schemas} schema(s).`,
  );
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /rls-check-cli\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  void runRlsCheckCli(process.argv.slice(2), process.env).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
