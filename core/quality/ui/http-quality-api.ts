import { z } from 'zod';
import {
  dispositionResultSchema,
  inspectionMovePaths,
  moveToInspectionResultSchema,
  qualityCommandPaths,
  qualityReadPaths,
  receivingFindingsSchema,
  worklistPageSchema,
  worklistRowSchema,
  type WorklistQuery,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { DecisionFailure, QualityDecisionApi } from './quality-read-api';

const FALLBACK_FAILURE: DecisionFailure = {
  code: 'WRITE-001',
  message: 'The request is not valid.',
};

const envelopeSchema = z.object({ ['data']: z.unknown() });

function withId(path: string, requestId: string): string {
  return path.replace('{requestId}', encodeURIComponent(requestId));
}

function queryString(query: WorklistQuery): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(name, String(value));
    }
  }
  return params.toString();
}

async function readFailure(response: Response): Promise<DecisionFailure> {
  const parsed = writeFailureSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : FALLBACK_FAILURE;
}

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

/** Browser client for the quality routes. The shell proxies `/v1` to the api. */
export function httpQualityApi(fetchImpl: typeof fetch = fetch): QualityDecisionApi {
  const send = (path: string, init: RequestInit = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    async worklist(query) {
      const response = await send(`${qualityReadPaths.worklist}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('Inspection requests could not be loaded.');
      }
      return worklistPageSchema.parse(await readData(response));
    },
    async request(requestId) {
      const response = await send(withId(qualityReadPaths.request, requestId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The inspection request could not be loaded.');
      }
      return worklistRowSchema.parse(await readData(response));
    },
    async findings(requestId) {
      const response = await send(withId(qualityReadPaths.findings, requestId));
      if (!response.ok) {
        throw new Error('The receiving findings could not be loaded.');
      }
      return receivingFindingsSchema.parse(await readData(response));
    },
    async decide(command) {
      const response = await send(withId(qualityCommandPaths.disposition, command.requestId), {
        method: 'POST',
        body: JSON.stringify(command),
      });
      if (!response.ok) {
        return { ok: false, failure: await readFailure(response) };
      }
      return { ok: true, result: dispositionResultSchema.parse(await readData(response)) };
    },
    async moveToInspection(command) {
      const response = await send(withId(inspectionMovePaths.move, command.requestId), {
        method: 'POST',
        body: JSON.stringify(command),
      });
      if (!response.ok) {
        return { ok: false, failure: await readFailure(response) };
      }
      return { ok: true, result: moveToInspectionResultSchema.parse(await readData(response)) };
    },
  };
}
