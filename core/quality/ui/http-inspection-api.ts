import { z } from 'zod';
import {
  capturePaths,
  captureResultSchema,
  inspectionPaths,
  inspectionRunSchema,
  inspectionSetupSchema,
  removeSampleUnitResultSchema,
  samplingPaths,
  standardLimitsPaths,
  standardLimitsSchema,
  startInspectionResultSchema,
  type InspectionSetup,
  type StandardLimits,
} from '@loomtiq/contracts';
import { readCommandRefusal } from '@loomtiq/write/envelope';
import type { InspectionOutcome, QualityInspectionApi } from './quality-inspection-api';
import { uploadDefectPhoto } from './upload-defect-photo';

const envelopeSchema = z.object({ ['data']: z.unknown() });

function withId(path: string, name: 'requestId' | 'inspectionUnitId', id: string): string {
  return path.replace(`{${name}}`, encodeURIComponent(id));
}

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

/** Sends a request as the signed-in user, with a JSON body. */
function jsonSender(fetchImpl: typeof fetch) {
  return (path: string, init: RequestInit = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });
}

/** The standards, severity classes, zones and defects the inspector may choose from. */
async function readSetup(send: ReturnType<typeof jsonSender>): Promise<InspectionSetup> {
  const response = await send(inspectionPaths.setup);
  if (!response.ok) {
    throw new Error('The inspection standards could not be loaded.');
  }
  return inspectionSetupSchema.parse(await readData(response));
}

/** The limits in force for one standard. Null when the standard has none. */
async function readStandardLimits(
  send: ReturnType<typeof jsonSender>,
  standardCode: string,
): Promise<StandardLimits | null> {
  const path = standardLimitsPaths.limits.replace(
    '{standardCode}',
    encodeURIComponent(standardCode),
  );
  const response = await send(path);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The limits of the standard could not be loaded.');
  }
  return standardLimitsSchema.parse(await readData(response));
}

/** Browser client for the inspection routes. The shell proxies `/v1` to the api. */
export function httpInspectionApi(fetchImpl: typeof fetch = fetch): QualityInspectionApi {
  const send = jsonSender(fetchImpl);

  async function post<Result>(
    path: string,
    command: object,
    resultSchema: z.ZodType<Result>,
  ): Promise<InspectionOutcome<Result>> {
    const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
    if (!response.ok) {
      return { ok: false, failure: await readCommandRefusal(response) };
    }
    return { ok: true, result: resultSchema.parse(await readData(response)) };
  }

  function postToRequest<Result>(
    path: string,
    command: { requestId: string },
    resultSchema: z.ZodType<Result>,
  ) {
    return post(withId(path, 'requestId', command.requestId), command, resultSchema);
  }

  function postToUnit<Result>(
    path: string,
    command: { inspectionUnitId: string },
    resultSchema: z.ZodType<Result>,
  ) {
    return post(withId(path, 'inspectionUnitId', command.inspectionUnitId), command, resultSchema);
  }

  const capture = (path: string, command: { inspectionUnitId: string }) =>
    postToUnit(path, command, captureResultSchema);

  return {
    setup: () => readSetup(send),
    limits: (standardCode) => readStandardLimits(send, standardCode),
    startInspection: (command) =>
      postToRequest(inspectionPaths.start, command, startInspectionResultSchema),
    async run(requestId) {
      const response = await send(withId(capturePaths.run, 'requestId', requestId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The inspection could not be loaded.');
      }
      return inspectionRunSchema.parse(await readData(response));
    },
    recordResult: (command) => capture(capturePaths.result, command),
    recordDefect: (command) => capture(capturePaths.defect, command),
    voidLine: (command) => capture(capturePaths.voidLine, command),
    finishUnit: (command) => capture(capturePaths.finishUnit, command),
    removeSampleUnit: (command) =>
      postToUnit(samplingPaths.removeUnit, command, removeSampleUnitResultSchema),
    uploadPhoto: (file) => uploadDefectPhoto(fetchImpl, file),
    finishInspection: (command) =>
      postToRequest(capturePaths.finishInspection, command, startInspectionResultSchema),
  };
}
