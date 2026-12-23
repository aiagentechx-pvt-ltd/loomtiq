import { z } from 'zod';
import {
  capturePaths,
  captureResultSchema,
  inspectionPaths,
  inspectionRunSchema,
  inspectionSetupSchema,
  startInspectionResultSchema,
} from '@loomtiq/contracts';
import { readCommandRefusal } from '@loomtiq/write/envelope';
import type { InspectionOutcome, QualityInspectionApi } from './quality-inspection-api';

const envelopeSchema = z.object({ ['data']: z.unknown() });

function withId(path: string, name: 'requestId' | 'inspectionUnitId', id: string): string {
  return path.replace(`{${name}}`, encodeURIComponent(id));
}

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

/** Browser client for the inspection routes. The shell proxies `/v1` to the api. */
export function httpInspectionApi(fetchImpl: typeof fetch = fetch): QualityInspectionApi {
  const send = (path: string, init: RequestInit = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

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

  function postToUnit(path: string, command: { inspectionUnitId: string }) {
    return post(
      withId(path, 'inspectionUnitId', command.inspectionUnitId),
      command,
      captureResultSchema,
    );
  }

  return {
    async setup() {
      const response = await send(inspectionPaths.setup);
      if (!response.ok) {
        throw new Error('The inspection standards could not be loaded.');
      }
      return inspectionSetupSchema.parse(await readData(response));
    },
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
    recordResult: (command) => postToUnit(capturePaths.result, command),
    recordDefect: (command) => postToUnit(capturePaths.defect, command),
    voidLine: (command) => postToUnit(capturePaths.voidLine, command),
    finishUnit: (command) => postToUnit(capturePaths.finishUnit, command),
    finishInspection: (command) =>
      postToRequest(capturePaths.finishInspection, command, startInspectionResultSchema),
  };
}
