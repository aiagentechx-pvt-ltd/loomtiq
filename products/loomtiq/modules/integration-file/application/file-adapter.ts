import { type ConnectionTest, type ErrorClass } from '@loomtiq/contracts';
import { z } from 'zod';
import type {
  AdapterTarget,
  IntegrationAdapter,
  OutboundDocument,
  SendResult,
} from '@loomtiq/integration';
import { CsvValueRefusedError } from '../domain/csv-lines';
import { fileCapabilities, fileSettingFields } from '../domain/adapter-description';
import { fileContentOf, fileNameOf } from '../domain/file-document';
import {
  fileSettingsSchema,
  SANDBOX_FOLDER,
  settingProblems,
  type FileSettings,
} from '../domain/file-settings';
import {
  errorCode,
  flushRelease,
  LinkedFolderError,
  makeFolder,
  openFolder,
  prepareDocument,
  probeFolder,
  ReleaseFailedError,
  releaseDocument,
  traceOf,
  type FolderPlace,
} from '../infra/folder-target';

const ADAPTER_KEY = 'file';

/** A folder has no document number to answer with, so a sent file is "delivered", never "posted" (design §9). */
const externalReference = { system: ADAPTER_KEY, documentNumber: null, year: null, lines: [] };

function failed(errorClass: ErrorClass, message: string): SendResult {
  return { kind: 'failed', errorClass, message, retryAfterSeconds: null };
}

/** A disk or folder failure is an answer; anything else is a fault of ours and is thrown on. */
function isFolderFailure(error: unknown): boolean {
  return error instanceof LinkedFolderError || errorCode(error) !== null;
}

/** Says what a person can check, without the server's own path. */
function folderProblem(error: unknown, folder: string): string {
  if (error instanceof LinkedFolderError) return error.message;
  const code = errorCode(error);
  return code === 'ENOENT'
    ? `The folder ${folder} is not there. Mount its share first, then test the connection.`
    : `The folder ${folder} cannot be used (${code}).`;
}

function assertReference(reference: string): void {
  if (!z.uuid().safeParse(reference).success) {
    throw new Error(`The reference ${reference} is not an id.`);
  }
}

interface FileTarget {
  readonly place: FolderPlace;
  readonly settings: FileSettings;
}

/** The connection's stored settings, checked again here because they come from outside the module. */
function fileTargetOf(rootPath: string, target: AdapterTarget): FileTarget {
  const settings = fileSettingsSchema.parse(target.settings);
  const segments = settings.folder.split('/');
  return {
    settings,
    place: {
      rootPath,
      tenantId: target.tenantId,
      segments: target.sandbox ? [...segments, SANDBOX_FOLDER] : segments,
    },
  };
}

async function sendFile(
  { place, settings }: FileTarget,
  document: OutboundDocument,
  signal: AbortSignal,
): Promise<SendResult> {
  const { reference } = document;
  const file = { reference, fileName: fileNameOf(document, settings.format) };
  const folderPath = await openFolder(place);
  const trace = await traceOf(folderPath, reference);
  if (trace.state === 'released') {
    await flushRelease(folderPath, reference);
    return { kind: 'sent', externalReference };
  }
  if (trace.state === 'prepared' && trace.fileName !== file.fileName) {
    return failed(
      'data',
      `The document waits as ${trace.fileName}, from before the format was changed. Set the format back, then retry.`,
    );
  }
  if (trace.state === 'none') {
    // Only now: a code that changed since must not stop a document that was already written.
    const content = fileContentOf(document, settings.format);
    await prepareDocument(folderPath, { ...file, content });
  }
  // A call that hung and woke up late must not release: its retry, or a person, has taken over.
  if (signal.aborted) {
    return failed('system_down', `The file ${file.fileName} was not sent in time.`);
  }
  await releaseDocument(folderPath, file);
  return { kind: 'sent', externalReference };
}

type TestStep = ConnectionTest['steps'][number];

/** Makes the live and the sandbox folder, then tries in each what a send needs. */
async function testFolder(rootPath: string, target: AdapterTarget): Promise<TestStep[]> {
  const live = fileTargetOf(rootPath, { ...target, sandbox: false });
  const sandbox = fileTargetOf(rootPath, { ...target, sandbox: true });
  const { folder } = live.settings;
  const steps: TestStep[] = [];
  const runStep = async (key: string, run: () => Promise<string | null>): Promise<void> => {
    if (steps.some((step) => step.result === 'failed')) return;
    try {
      steps.push({ key, result: 'ok', message: await run() });
    } catch (error) {
      if (!isFolderFailure(error)) throw error;
      steps.push({ key, result: 'failed', message: folderProblem(error, folder) });
    }
  };
  await runStep('folder', async () => {
    const { made: liveMade } = await makeFolder(live.place);
    const { made: sandboxMade } = await makeFolder(sandbox.place);
    return liveMade || sandboxMade
      ? `The folder ${folder} was not set up yet, and now it is. If it should be a share, check that the share is mounted before documents are sent.`
      : null;
  });
  await runStep('write', async () => {
    await probeFolder(live.place);
    await probeFolder(sandbox.place);
    return null;
  });
  return steps;
}

/** Sends each record as one file into a folder below `rootPath`, which the deployment sets. */
export function fileAdapter({ rootPath }: { readonly rootPath: string }): IntegrationAdapter {
  return {
    key: ADAPTER_KEY,
    labelKey: 'integration.adapter.file.label',
    capabilities: fileCapabilities,
    settingFields: fileSettingFields,
    checkSettings: settingProblems,
    test: (target) => testFolder(rootPath, target),

    async send(target, document, signal) {
      assertReference(document.reference);
      const fileTarget = fileTargetOf(rootPath, target);
      try {
        return await sendFile(fileTarget, document, signal);
      } catch (error) {
        if (error instanceof CsvValueRefusedError) return failed('data', error.message);
        if (error instanceof ReleaseFailedError) return failed('unknown_outcome', error.message);
        if (isFolderFailure(error))
          return failed('system_down', folderProblem(error, fileTarget.settings.folder));
        throw error;
      }
    },

    async findByReference(target, { reference }) {
      assertReference(reference);
      const { place } = fileTargetOf(rootPath, target);
      try {
        const folderPath = await openFolder(place);
        const trace = await traceOf(folderPath, reference);
        if (trace.state === 'none') return { kind: 'cannot_tell' };
        if (trace.state === 'prepared') return { kind: 'absent' };
        await flushRelease(folderPath, reference);
        return { kind: 'found', externalReference };
      } catch (error) {
        if (!isFolderFailure(error)) throw error;
        return { kind: 'cannot_tell' };
      }
    },
  };
}
