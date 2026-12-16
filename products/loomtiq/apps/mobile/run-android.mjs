import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

const jdkHome =
  process.env.JAVA_HOME ?? 'C:\\Program Files\\Eclipse Adoptium\\jdk-17.0.17.10-hotspot';
const androidSdkLicense = '24333f8a63b6825ea9c5514f83c2829b004d1fee';

function commandEnv() {
  if (!existsSync(jdkHome)) {
    throw new Error(`JDK 17 was not found at ${jdkHome}`);
  }
  return {
    ...process.env,
    JAVA_HOME: jdkHome,
    PATH: `${join(jdkHome, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
  };
}

function writeSdkLicense(androidHome) {
  const licensesDir = join(androidHome, 'licenses');
  mkdirSync(licensesDir, { recursive: true });
  const licensePath = join(licensesDir, 'android-sdk-license');
  const current = existsSync(licensePath) ? readFileSync(licensePath, 'utf8') : '';
  if (current.includes(androidSdkLicense)) {
    return;
  }
  const body =
    current.trim() === '' ? androidSdkLicense : `${current.trim()}\n${androidSdkLicense}`;
  writeFileSync(licensePath, `${body}\n`);
}

function runProcess(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: 'inherit',
      shell: false,
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${command} exited with ${code}`));
    });
  });
}

function acceptSdkLicenses(env) {
  const androidHome = env.ANDROID_HOME;
  if (!androidHome) {
    throw new Error('ANDROID_HOME is not set');
  }
  // Gradle checks this licence file before it downloads SDK parts; the README has the manual
  // sdkmanager steps if a download is still blocked.
  writeSdkLicense(androidHome);
}

async function main() {
  const env = commandEnv();
  acceptSdkLicenses(env);
  const require = createRequire(import.meta.url);
  const expoCli = join(dirname(require.resolve('expo/package.json')), 'bin', 'cli');
  await runProcess(process.execPath, [expoCli, 'run:android'], env);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
