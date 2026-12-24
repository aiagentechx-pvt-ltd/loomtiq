import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileAdapter } from '../application/file-adapter';

export const TENANT = '018f0000-0000-7000-8000-000000000001';
const CONNECTION = '018f0000-0000-7000-8000-000000000002';

export const noTimeLimit = () => new AbortController().signal;

/** An adapter on a new, real root folder. The connection test has made the connection's folder. */
export async function adapterOnNewRoot(
  settings: Record<string, string> = { folder: 'stock/out', format: 'json' },
) {
  const rootPath = await realpath(await mkdtemp(join(tmpdir(), 'integration-file-')));
  const adapter = fileAdapter({ rootPath });
  const target = { tenantId: TENANT, connectionId: CONNECTION, settings, sandbox: false };
  await adapter.test(target, noTimeLimit());
  const folderPath = join(rootPath, TENANT, ...(settings['folder'] ?? '').split('/'));
  return {
    rootPath,
    adapter,
    target,
    folderPath,
    remove: () => rm(rootPath, { recursive: true, force: true }),
  };
}

/** What the external system sees in a folder: its files, without the work and sandbox folders. */
export async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
}
