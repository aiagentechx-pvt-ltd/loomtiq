import {
  integrationOperationsPaths,
  stockCheckSchema,
  stockSnapshotPreviewSchema,
  stockSnapshotResultSchema,
} from '@loomtiq/contracts';
import { newCommandId, type createScreenHttp } from '@loomtiq/ui/form';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { z } from 'zod';
import type { IntegrationApi, IntegrationWriteResult } from './integration-api';

/** Longer than other calls: the file goes up first. */
const UPLOAD_TIMEOUT_MS = 60_000;
const CONNECTION_ID = '{connectionId}';

/** Posts a form. The browser sets its content type, because that carries the boundary of the parts. */
async function postForm<Result>(
  fetchImpl: typeof fetch,
  { path, parts }: { path: string; parts: Record<string, string | File> },
  schema: z.ZodType<Result>,
): Promise<IntegrationWriteResult<Result>> {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    form.append(name, value);
  }
  const response = await fetchImpl(path, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    headers: { 'X-Request-Id': newCommandId() },
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  return response.ok
    ? { ok: true, result: schema.parse(await readWriteSuccessData(response)) }
    : { ok: false, failure: await readCommandRefusal(response) };
}

/** The routes of the stock file and of the check that compares it. */
export function stockCheckRoutes(
  http: ReturnType<typeof createScreenHttp>,
  fetchImpl: typeof fetch,
): Pick<
  IntegrationApi,
  'latestStockCheck' | 'previewStockSnapshot' | 'importStockSnapshot' | 'runStockCheck'
> {
  return {
    latestStockCheck: (connectionId) =>
      http.read(
        withPathId(integrationOperationsPaths.latestStockCheck, CONNECTION_ID, connectionId),
        {
          schema: stockCheckSchema.nullable(),
          failureMessage: 'The stock check could not be loaded.',
        },
      ),
    previewStockSnapshot: ({ connectionId, ...parts }) =>
      postForm(
        fetchImpl,
        {
          path: withPathId(
            integrationOperationsPaths.stockSnapshotPreview,
            CONNECTION_ID,
            connectionId,
          ),
          parts,
        },
        stockSnapshotPreviewSchema,
      ),
    importStockSnapshot: ({ connectionId, ...parts }) =>
      postForm(
        fetchImpl,
        {
          path: withPathId(integrationOperationsPaths.stockSnapshots, CONNECTION_ID, connectionId),
          parts,
        },
        stockSnapshotResultSchema,
      ),
    runStockCheck: ({ connectionId, commandId }) =>
      http.command(
        withPathId(integrationOperationsPaths.stockChecks, CONNECTION_ID, connectionId),
        { commandId },
        stockCheckSchema,
      ),
  };
}
