const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env, then run pnpm e2e.`);
  }
  return value;
}

/** The suite seeds data and changes the security policy, so it never runs on a shared database. */
export function requireLocalDatabase(name: 'DATABASE_URL' | 'IAM_DATABASE_URL'): void {
  const { hostname } = new URL(requiredSetting(name));
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(`The smoke test runs on a local database only. ${name} names ${hostname}.`);
  }
}
