import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** `base` pointed at another database as `login`, whose local password is its own name. */
export function databaseUrl(base: string, database: string, login: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  url.username = login;
  url.password = login;
  return url.toString();
}

/** Writes a module's migrations folder: the journal and one file for each tag in `sql`. */
export function writeJournal(
  folder: string,
  entries: Array<{ idx: number; when: number; tag: string }>,
  sql: Record<string, string>,
): void {
  mkdirSync(join(folder, 'meta'), { recursive: true });
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: entries.map((entry) => ({ ...entry, version: '7', breakpoints: true })),
    }),
  );
  for (const [tag, contents] of Object.entries(sql)) {
    writeFileSync(join(folder, `${tag}.sql`), contents);
  }
}
