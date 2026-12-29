import {
  allocateResultSchema,
  allocationBoardPageSchema,
  allocationBoardPaths,
  allocationBoardSummarySchema,
  allocationHoldPageSchema,
  allocationPaths,
  allocationProposalSchema,
  documentHistoryPageSchema,
  documentHistoryPaths,
  issueAgainstRequestResultSchema,
  materialRequestPageSchema,
  materialRequestPaths,
  materialRequestSchema,
  raiseMaterialRequestResultSchema,
  releaseReservationsResultSchema,
  requestableItemPageSchema,
  requestableItemPaths,
  requestReservationsSchema,
  issueUnitsAgainstRequestResultSchema,
  unitIssuePaths,
  type IssueUnitsAgainstRequestCommand,
  type IssueUnitsAgainstRequestResult,
} from '@loomtiq/contracts';
import { postCommand } from './http-inventory-command-api';
import { queryString, readData, send } from './http-inventory-read-api';
import type { MaterialRequestApi, RaiseApi } from './material-request-api';

function withRequestId(path: string, materialRequestId: string): string {
  return path.replace('{materialRequestId}', encodeURIComponent(materialRequestId));
}

async function readParsed<Result>(options: {
  fetchImpl: typeof fetch;
  path: string;
  failure: string;
  parse: (value: unknown) => Result;
}): Promise<Result> {
  const response = await send(options.fetchImpl, options.path);
  if (!response.ok) {
    throw new Error(options.failure);
  }
  return options.parse(await readData(response));
}

/** The calls the raise screen makes: the items a request may ask for, and the request itself. */
function httpRaiseApi(fetchImpl: typeof fetch): RaiseApi {
  return {
    raise: (command) =>
      postCommand({
        fetchImpl,
        path: materialRequestPaths.requests,
        command,
        parse: (value) => raiseMaterialRequestResultSchema.parse(value),
      }),
    requestableItems: (query) =>
      readParsed({
        fetchImpl,
        path: `${requestableItemPaths.items}?${queryString(query)}`,
        failure: 'The items could not be loaded.',
        parse: (value) => requestableItemPageSchema.parse(value),
      }),
  };
}

function readHistory(fetchImpl: typeof fetch, materialRequestId: string, pageToken?: string) {
  const path = documentHistoryPaths.materialRequest.replace(
    '{documentId}',
    encodeURIComponent(materialRequestId),
  );
  return readParsed({
    fetchImpl,
    path: `${path}?${queryString({ pageToken })}`,
    failure: 'The history could not be loaded.',
    parse: (value) => documentHistoryPageSchema.parse(value),
  });
}

/** One request, or null when the server does not know it (404). */
async function readRequestOrNull(fetchImpl: typeof fetch, materialRequestId: string) {
  const response = await send(
    fetchImpl,
    withRequestId(materialRequestPaths.request, materialRequestId),
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The material request could not be loaded.');
  }
  return materialRequestSchema.parse(await readData(response));
}

/** Issues whole handling units (packages) against a material request's lines (INV-M2-T23b). */
export function issueUnitsAgainstRequest(
  command: IssueUnitsAgainstRequestCommand,
  fetchImpl: typeof fetch = fetch,
): Promise<IssueUnitsAgainstRequestResult> {
  return postCommand({
    fetchImpl,
    path: unitIssuePaths.issueUnits,
    command,
    parse: (value) => issueUnitsAgainstRequestResultSchema.parse(value),
  });
}

/** Browser client for the material request, allocation and issue routes. The shell proxies `/v1` to the api. */
export function httpMaterialRequestApi(fetchImpl: typeof fetch = fetch): MaterialRequestApi {
  const read = <Result>(path: string, failure: string, parse: (value: unknown) => Result) =>
    readParsed({ fetchImpl, path, failure, parse });
  const post = <Result>(path: string, command: unknown, parse: (value: unknown) => Result) =>
    postCommand({ fetchImpl, path, command, parse });

  return {
    requests: (query) =>
      read(
        `${materialRequestPaths.requests}?${queryString(query)}`,
        'Material requests could not be loaded.',
        (value) => materialRequestPageSchema.parse(value),
      ),
    request: (materialRequestId) => readRequestOrNull(fetchImpl, materialRequestId),
    reservations: (materialRequestId) =>
      read(
        withRequestId(allocationPaths.requestReservations, materialRequestId),
        'The reservations could not be loaded.',
        (value) => requestReservationsSchema.parse(value),
      ),
    board: (query) =>
      read(
        `${allocationBoardPaths.board}?${queryString(query)}`,
        'The allocation board could not be loaded.',
        (value) => allocationBoardPageSchema.parse(value),
      ),
    boardSummary: (window) =>
      read(
        `${allocationBoardPaths.summary}?${queryString({ window })}`,
        'The allocation board summary could not be loaded.',
        (value) => allocationBoardSummarySchema.parse(value),
      ),
    holds: (query) =>
      read(
        `${allocationBoardPaths.holds}?${queryString(query)}`,
        'The allocation holds could not be loaded.',
        (value) => allocationHoldPageSchema.parse(value),
      ),
    proposal: (query) =>
      read(
        `${allocationPaths.proposal}?${queryString(query)}`,
        'The allocation proposal could not be loaded.',
        (value) => allocationProposalSchema.parse(value),
      ),
    allocate: (command) =>
      post(allocationPaths.allocate, command, (value) => allocateResultSchema.parse(value)),
    release: (command) =>
      post(allocationPaths.release, command, (value) =>
        releaseReservationsResultSchema.parse(value),
      ),
    issue: (command) =>
      post(allocationPaths.issue, command, (value) => issueAgainstRequestResultSchema.parse(value)),
    ...httpRaiseApi(fetchImpl),
    history: (materialRequestId, pageToken) => readHistory(fetchImpl, materialRequestId, pageToken),
  };
}
