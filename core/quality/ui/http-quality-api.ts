import { z } from 'zod';
import {
  dispositionResultSchema,
  inspectionAssigneesSchema,
  inspectionMovePaths,
  inspectionRequestResultSchema,
  moveToInspectionResultSchema,
  qualityCommandPaths,
  qualityMeasurePaths,
  qualityMeasuresSchema,
  qualityReadPaths,
  receiptRejectedSchema,
  receiptResultRecordedSchema,
  receivingFindingsSchema,
  worklistPageSchema,
  worklistRowSchema,
  worklistSummaryPaths,
  worklistSummarySchema,
  type AssignInspectionRequestInput,
  type RecordReceiptResultInput,
  type RejectReceiptInput,
  type ReportPeriodQuery,
  type WorklistQuery,
} from '@loomtiq/contracts';
import { readCommandRefusal } from '@loomtiq/write/envelope';
import type { QualityDecisionApi } from './quality-read-api';

const envelopeSchema = z.object({ ['data']: z.unknown() });

function withId(path: string, requestId: string): string {
  return path.replace('{requestId}', encodeURIComponent(requestId));
}

function queryString(query: WorklistQuery | ReportPeriodQuery): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(name, String(value));
    }
  }
  return params.toString();
}

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

type QualitySend = (path: string, init?: RequestInit) => Promise<Response>;

async function postCommand<Result>(input: {
  send: QualitySend;
  path: string;
  command: object;
  resultSchema: z.ZodType<Result>;
}): Promise<
  | { ok: true; result: Result }
  | { ok: false; failure: Awaited<ReturnType<typeof readCommandRefusal>> }
> {
  const response = await input.send(input.path, {
    method: 'POST',
    body: JSON.stringify(input.command),
  });
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) };
  }
  return { ok: true, result: input.resultSchema.parse(await readData(response)) };
}

async function readWorklist(send: QualitySend, query: WorklistQuery) {
  const response = await send(`${qualityReadPaths.worklist}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('Inspection requests could not be loaded.');
  }
  return worklistPageSchema.parse(await readData(response));
}

async function readWorklistSummary(send: QualitySend) {
  const response = await send(worklistSummaryPaths.summary);
  if (!response.ok) {
    throw new Error('The worklist figures could not be loaded.');
  }
  return worklistSummarySchema.parse(await readData(response));
}

async function readMeasures(send: QualitySend, query: ReportPeriodQuery) {
  const response = await send(`${qualityMeasurePaths.measures}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('The quality measures could not be loaded.');
  }
  return qualityMeasuresSchema.parse(await readData(response));
}

async function readRequest(send: QualitySend, requestId: string) {
  const response = await send(withId(qualityReadPaths.request, requestId));
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The inspection request could not be loaded.');
  }
  return worklistRowSchema.parse(await readData(response));
}

async function readAssignees(send: QualitySend) {
  const response = await send(qualityReadPaths.assignees);
  if (!response.ok) {
    throw new Error('The people who can take a request could not be loaded.');
  }
  return inspectionAssigneesSchema.parse(await readData(response));
}

async function readFindings(send: QualitySend, requestId: string) {
  const response = await send(withId(qualityReadPaths.findings, requestId));
  if (!response.ok) {
    throw new Error('The receiving findings could not be loaded.');
  }
  return receivingFindingsSchema.parse(await readData(response));
}

/** Browser client for the quality routes. The shell proxies `/v1` to the api. */
export function httpQualityApi(fetchImpl: typeof fetch = fetch): QualityDecisionApi {
  const send: QualitySend = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    worklist: (query) => readWorklist(send, query),
    worklistSummary: () => readWorklistSummary(send),
    measures: (query) => readMeasures(send, query),
    request: (requestId) => readRequest(send, requestId),
    findings: (requestId) => readFindings(send, requestId),
    decide: (command) =>
      postCommand({
        send,
        path: withId(qualityCommandPaths.disposition, command.requestId),
        command,
        resultSchema: dispositionResultSchema,
      }),
    moveToInspection: (command) =>
      postCommand({
        send,
        path: withId(inspectionMovePaths.move, command.requestId),
        command,
        resultSchema: moveToInspectionResultSchema,
      }),
    assignees: () => readAssignees(send),
    assign: (command: AssignInspectionRequestInput) =>
      postCommand({
        send,
        path: withId(qualityCommandPaths.assignment, command.requestId),
        command,
        resultSchema: inspectionRequestResultSchema,
      }),
    recordReceiptResult: (command: RecordReceiptResultInput) =>
      postCommand({
        send,
        path: qualityCommandPaths.receiptResults,
        command,
        resultSchema: receiptResultRecordedSchema,
      }),
    rejectReceipt: (command: RejectReceiptInput) =>
      postCommand({
        send,
        path: qualityCommandPaths.receiptRejections,
        command,
        resultSchema: receiptRejectedSchema,
      }),
  };
}
