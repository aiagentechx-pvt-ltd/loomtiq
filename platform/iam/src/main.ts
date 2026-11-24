import { EnvironmentSettingsError, loadDotEnv, loadEnv, type IamEnv } from './env.js';
import { startIam } from './server.js';

async function main(): Promise<void> {
  loadDotEnv();
  let env: IamEnv;
  try {
    env = loadEnv();
  } catch (error) {
    const message = error instanceof EnvironmentSettingsError ? error.message : String(error);
    console.error(message);
    process.exit(1);
  }

  const running = await startIam(env);
  console.log(`iam listening on http://localhost:${running.port}`);
}

void main();
