import { z } from 'zod';
import {
  labellingPaths,
  printJobPageSchema,
  printResultSchema,
  printerSchema,
} from '@loomtiq/contracts';
import { readCommandRefusal } from '@loomtiq/write/envelope';
import type { LabellingApi, LabellingOutcome } from './labelling-api';

const envelopeSchema = z.object({ ['data']: z.unknown() });

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

const JSON_HEADERS = { 'content-type': 'application/json' };

/** Browser client for the labelling routes. The shell proxies `/v1` to the api. */
export function httpLabellingApi(fetchImpl: typeof fetch = fetch): LabellingApi {
  const send = (path: string, init: RequestInit = {}) =>
    fetchImpl(path, { credentials: 'same-origin', ...init, headers: JSON_HEADERS });

  async function post<Result>(
    path: string,
    command: object,
    schema: z.ZodType<Result>,
  ): Promise<LabellingOutcome<Result>> {
    const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
    if (response.ok) {
      return { ok: true, result: schema.parse(await readData(response)) };
    }
    return { ok: false, failure: await readCommandRefusal(response) };
  }

  return {
    async listPrinters() {
      const response = await send(labellingPaths.printers);
      if (!response.ok) {
        throw new Error('The printers could not be loaded.');
      }
      return z.array(printerSchema).parse(await readData(response));
    },
    savePrinter: (command) => post(labellingPaths.printers, command, printerSchema),
    async listJobs({ pageToken }) {
      const query = pageToken === undefined ? '' : `?pageToken=${encodeURIComponent(pageToken)}`;
      const response = await send(`${labellingPaths.jobs}${query}`);
      if (!response.ok) {
        throw new Error('The print log could not be loaded.');
      }
      return printJobPageSchema.parse(await readData(response));
    },
    print: (command) => post(labellingPaths.print, command, printResultSchema),
    reprint: (command) => post(labellingPaths.reprint, command, printResultSchema),
    newPalletLabels: (command) => post(labellingPaths.newPalletLabels, command, printResultSchema),
  };
}
