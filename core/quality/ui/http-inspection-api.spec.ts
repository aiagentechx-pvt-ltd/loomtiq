import { describe, expect, it, vi } from 'vitest';
import {
  captureErrors,
  startInspectionResultSchema,
  type InspectionRun,
  type StartInspectionInput,
  type StartInspectionResult,
} from '@loomtiq/contracts';
import { httpInspectionApi } from './http-inspection-api';
import { inspectionSetupSample } from './inspection-sample';
import { MemoryInspectionApi } from './memory-inspection-api';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
const unitId = '0199b2a0-7c31-7abc-8def-0a0000000001';
const businessDate = '2026-12-01';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function startCommand(commandId: string): StartInspectionInput {
  return {
    commandId,
    businessDate,
    requestId,
    expectedRequestVersion: 1,
    standardCode: 'standard_a',
  };
}

describe('http inspection api', () => {
  it('#956 TC4 reads the setup and the run from their contract paths and parses them', async () => {
    const memory = new MemoryInspectionApi();
    const started = await memory.startInspection(
      startCommand('0199b2a0-7c31-7abc-8def-0b0000000001'),
    );
    const run: InspectionRun | null = await memory.run(requestId);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: inspectionSetupSample }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: run }));
    fetchImpl.mockResolvedValueOnce(reply({}, 404));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpInspectionApi(fetchImpl);

    expect(started.ok).toBe(true);
    expect((await api.setup()).standards).toHaveLength(2);
    expect((await api.run(requestId))?.units).toHaveLength(2);
    expect(await api.run(requestId)).toBeNull();
    await expect(api.run(requestId)).rejects.toThrow();
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      '/v1/quality/inspection-setup',
      `/v1/quality/requests/${requestId}/inspection`,
      `/v1/quality/requests/${requestId}/inspection`,
      `/v1/quality/requests/${requestId}/inspection`,
    ]);
  });

  it('#2071 TC7 posts a unit taken out of the sample to its contract path', async () => {
    const commandId = '0199b2a0-7c31-7abc-8def-0b0000000003';
    const removal = { commandId, inspectionUnitId: unitId, replacementUnitId: requestId };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: removal }));

    const outcome = await httpInspectionApi(fetchImpl).removeSampleUnit({
      commandId,
      inspectionUnitId: unitId,
      reasonCode: 'not_found',
    });

    expect(outcome).toEqual({ ok: true, result: removal });
    const [path, init] = fetchImpl.mock.calls[0] ?? [];
    expect(`${init?.method ?? 'GET'} ${String(path)}`).toBe(
      `POST /v1/quality/inspection-units/${unitId}/sample-removal`,
    );
  });

  it('#956 TC4 posts each command to its contract path and parses the result', async () => {
    const commandId = '0199b2a0-7c31-7abc-8def-0b0000000002';
    const startResult = {
      commandId,
      requestId,
      inspectionId: '0199b2a0-7c31-7abc-8def-0c0000000001',
      version: 2,
      state: 'in_progress',
    };
    const captureResult = { commandId, lineId: null };
    const finishResult = { ...startResult, version: 3, state: 'awaiting_decision' };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: startResult }));
    fetchImpl.mockImplementation((path) =>
      Promise.resolve(
        reply({
          ['data']: String(path).endsWith('/inspection/finish') ? finishResult : captureResult,
        }),
      ),
    );
    const api = httpInspectionApi(fetchImpl);
    const envelope = { commandId, businessDate };

    const started = await api.startInspection(startCommand(commandId));
    await api.recordResult({
      ...envelope,
      inspectionUnitId: unitId,
      characteristicCode: 'width',
      value: { value: '1.5', unit: 'MTR' },
    });
    await api.recordDefect({
      ...envelope,
      inspectionUnitId: unitId,
      defectCode: 'defect_a',
      severityClass: 'minor',
      along: null,
      zone: null,
    });
    await api.voidLine({
      ...envelope,
      inspectionUnitId: unitId,
      lineKind: 'defect',
      lineId: unitId,
      reason: 'Entered by mistake',
    });
    await api.finishUnit({ ...envelope, inspectionUnitId: unitId });
    const finished = await api.finishInspection({
      ...envelope,
      requestId,
      expectedRequestVersion: 2,
    });

    expect(started).toEqual({ ok: true, result: startInspectionResultSchema.parse(startResult) });
    expect(finished).toEqual({ ok: true, result: finishResult });
    expect(
      fetchImpl.mock.calls.map(([path, init]) => `${init?.method ?? 'GET'} ${String(path)}`),
    ).toEqual([
      `POST /v1/quality/requests/${requestId}/inspection/start`,
      `POST /v1/quality/inspection-units/${unitId}/results`,
      `POST /v1/quality/inspection-units/${unitId}/defects`,
      `POST /v1/quality/inspection-units/${unitId}/voids`,
      `POST /v1/quality/inspection-units/${unitId}/finish`,
      `POST /v1/quality/requests/${requestId}/inspection/finish`,
    ]);
  });

  it('#1031 TC1 accepts the answer the finish route gives: the request with its new version and state', async () => {
    const commandId = '0199b2a0-7c31-7abc-8def-0b0000000004';
    const answer: StartInspectionResult = {
      commandId,
      requestId,
      inspectionId: '0199b2a0-7c31-7abc-8def-0c0000000001',
      version: 3,
      state: 'awaiting_decision',
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: answer }));

    const outcome = await httpInspectionApi(fetchImpl).finishInspection({
      commandId,
      businessDate,
      requestId,
      expectedRequestVersion: 2,
    });

    expect(outcome).toEqual({ ok: true, result: answer });
  });

  it('#956 TC4 returns a refused command as a failure with the server message', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ...captureErrors.unitFinished }, 409));
    const api = httpInspectionApi(fetchImpl);

    const outcome = await api.finishUnit({
      commandId: '0199b2a0-7c31-7abc-8def-0b0000000003',
      businessDate,
      inspectionUnitId: unitId,
    });

    expect(outcome).toEqual({ ok: false, failure: captureErrors.unitFinished });
  });
});
