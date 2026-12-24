import { randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import type { FileDocument, NamedDocument } from '../domain/file-document';

/** Inside the target folder, so that a release is a rename on one disk even when the folder is a mounted share. */
const WORK_FOLDER = '.work';
/** Keeps a prepared document's folder from ever being empty, so that no second call can replace it. */
const MARK_FILE = 'mark';
const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export interface FolderPlace {
  readonly rootPath: string;
  readonly tenantId: string;
  /** Below the tenant's folder. */
  readonly segments: readonly string[];
}

export class LinkedFolderError extends Error {
  constructor(folder: string) {
    super(`The folder ${folder} is a link, not a real folder.`);
    this.name = 'LinkedFolderError';
  }
}

/** The move out of the work folder failed, and the disk may have done it all the same. */
export class ReleaseFailedError extends Error {
  constructor(reference: string, reason: string, options?: ErrorOptions) {
    super(
      `The file of document ${reference} may or may not have been released (${reason}).`,
      options,
    );
    this.name = 'ReleaseFailedError';
  }
}

/** What the work folder says about one document. `prepared`: written whole, not released yet. */
export type DocumentTrace =
  | { readonly state: 'none' }
  | { readonly state: 'prepared'; readonly fileName: string }
  | { readonly state: 'released' };

export function errorCode(error: unknown): string | null {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;
}

async function tenantRoot({ rootPath, tenantId }: FolderPlace): Promise<string> {
  if (!TENANT_ID.test(tenantId)) {
    throw new Error(`The tenant id ${tenantId} cannot name a folder.`);
  }
  return join(await realpath(rootPath), tenantId);
}

/** The path of a folder that exists. Refuses a link anywhere below the tenant's folder. */
async function realFolder(tenantPath: string, segments: readonly string[]): Promise<string> {
  const path = join(tenantPath, ...segments);
  if ((await realpath(path)) !== path) {
    // No segments is the tenant's own folder, which has no name that a person would know.
    throw new LinkedFolderError(segments.join('/') || 'of this tenant');
  }
  return path;
}

/** Finds the connection's folder. Never makes it: a missing folder can mean that a share is not mounted. */
export async function openFolder(place: FolderPlace): Promise<string> {
  const tenantPath = await tenantRoot(place);
  await realFolder(tenantPath, [...place.segments, WORK_FOLDER]);
  return join(tenantPath, ...place.segments);
}

/**
 * Makes the folder and its work folder, one level at a time so that no level is made behind a link.
 * Says whether anything was missing.
 */
export async function makeFolder(place: FolderPlace): Promise<{ readonly made: boolean }> {
  const tenantPath = await tenantRoot(place);
  const levels = [...place.segments, WORK_FOLDER];
  let made = false;
  // Depth 0 is the tenant's own folder, which its first connection test also makes.
  for (let depth = 0; depth <= levels.length; depth += 1) {
    const segments = levels.slice(0, depth);
    try {
      await mkdir(join(tenantPath, ...segments));
      made = true;
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
    }
    await realFolder(tenantPath, segments);
  }
  return { made };
}

/**
 * Tries what a send needs, and removes what it wrote: a file in the work folder, and a new name in
 * the folder itself. That name is an empty folder, because the external system would read a file.
 */
export async function probeFolder(place: FolderPlace): Promise<void> {
  const folderPath = await openFolder(place);
  const work = join(folderPath, WORK_FOLDER);
  const probeFile = join(work, randomUUID());
  try {
    await writeFile(probeFile, '', { flag: 'wx', flush: true });
    await flushFolder(work);
  } finally {
    await rm(probeFile, { force: true });
  }
  const probeFolderPath = join(folderPath, randomUUID());
  await mkdir(probeFolderPath);
  try {
    await flushFolder(folderPath);
  } finally {
    await rmdir(probeFolderPath);
  }
}

export async function traceOf(folderPath: string, reference: string): Promise<DocumentTrace> {
  const prepared = join(folderPath, WORK_FOLDER, reference);
  const documentName = new RegExp(`^[a-z_]+-${reference}\\.[a-z]+$`);
  try {
    if ((await lstat(prepared)).isSymbolicLink()) {
      throw new LinkedFolderError(`${WORK_FOLDER}/${reference}`);
    }
    // A share can leave files of its own here, such as `._<name>`, so only the document's whole name counts.
    const fileName = (await readdir(prepared)).find((name) => documentName.test(name));
    return fileName === undefined ? { state: 'released' } : { state: 'prepared', fileName };
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { state: 'none' };
    throw error;
  }
}

/** Puts a folder's names on the disk, so that a power cut cannot undo a rename. Windows has no such call. */
async function flushFolder(path: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(path, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Writes the whole document into the work folder, once. A document that another call prepared first
 * stays as it is.
 */
export async function prepareDocument(folderPath: string, document: FileDocument): Promise<void> {
  const work = join(folderPath, WORK_FOLDER);
  const prepared = join(work, document.reference);
  const draft = join(work, randomUUID());
  await mkdir(draft);
  try {
    await writeFile(join(draft, document.fileName), document.content, { flush: true });
    await writeFile(join(draft, MARK_FILE), '', { flush: true });
    await flushFolder(draft);
    await rename(draft, prepared).catch(async (error: unknown) => {
      if (!(await exists(prepared))) throw error;
    });
    await flushFolder(work);
  } finally {
    await rm(draft, { recursive: true, force: true });
  }
}

/**
 * Makes a release last through a power cut. Whoever answers "sent" calls it first, because the call
 * that moved the file may have died before it could.
 */
export async function flushRelease(folderPath: string, reference: string): Promise<void> {
  await flushFolder(folderPath);
  await flushFolder(join(folderPath, WORK_FOLDER, reference));
}

/** Names the code only: a message of the disk holds the server's own path. */
function releaseFailure(reference: string, cause: unknown): ReleaseFailedError {
  return new ReleaseFailedError(reference, errorCode(cause) ?? 'unknown', { cause });
}

/**
 * Moves a prepared document to where the external system reads it. The move uses the document up, so
 * only one call can release it; a call that comes second finds it released.
 */
export async function releaseDocument(
  folderPath: string,
  { reference, fileName }: NamedDocument,
): Promise<void> {
  try {
    await rename(join(folderPath, WORK_FOLDER, reference, fileName), join(folderPath, fileName));
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw releaseFailure(reference, error);
  }
  try {
    if ((await traceOf(folderPath, reference)).state !== 'released') {
      throw new ReleaseFailedError(reference, 'its work folder does not show it as released');
    }
    await flushRelease(folderPath, reference);
  } catch (error) {
    throw error instanceof ReleaseFailedError ? error : releaseFailure(reference, error);
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false;
    throw error;
  }
}
