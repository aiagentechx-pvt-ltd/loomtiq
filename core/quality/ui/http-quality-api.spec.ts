import { describe, expect, it, vi } from 'vitest';
import type { AssignInspectionRequestInput } from '@loomtiq/contracts';
import { httpQualityApi } from './http-quality-api';
import { MemoryQualityReadApi } from './memory-quality-read-api';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http quality measures', () => {
  it('#1274 TC1 reads the measures of a period from the contract path', async () => {
    const measures = await new MemoryQualityReadApi().measures();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: measures }));

    expect(await httpQualityApi(fetchImpl).measures({ period: 'this_week' })).toEqual(measures);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/measures?period=this_week');
  });

  it('#1274 TC6 says that the measures could not be loaded when the route refuses', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 403));

    await expect(httpQualityApi(fetchImpl).measures({ period: 'this_week' })).rejects.toThrow(
      'The quality measures could not be loaded.',
    );
  });
});

describe('http quality worklist summary', () => {
  it('#1826 reads the figures from the contract path', async () => {
    const summary = await new MemoryQualityReadApi().worklistSummary();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: summary }));

    expect(await httpQualityApi(fetchImpl).worklistSummary()).toEqual(summary);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/worklist-summary');
  });
});

describe('http quality assignment', () => {
  const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
  const command: AssignInspectionRequestInput = {
    commandId: '0199b2a0-7c31-7abc-8def-0b0000000001',
    requestId,
    expectedVersion: 1,
    assigneeId: '0199b2a0-7c31-7abc-8def-050000000001',
  };

  it('#1821 TC1 reads the people from the contract path, and says so when they cannot be loaded', async () => {
    const assignees = await new MemoryQualityReadApi().assignees();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: assignees }))
      .mockResolvedValueOnce(reply({}, 403));
    const api = httpQualityApi(fetchImpl);

    expect(await api.assignees()).toEqual(assignees);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/assignees');
    await expect(api.assignees()).rejects.toThrow(
      'The people who can take a request could not be loaded.',
    );
  });

  it('#1821 TC1 posts the assignment to the address of its request', async () => {
    const result = { commandId: command.commandId, requestId, version: 2, state: 'ready' };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: result }));

    expect(await httpQualityApi(fetchImpl).assign(command)).toEqual({ ok: true, result });

    const [path, init] = fetchImpl.mock.calls[0] ?? [];
    expect(path).toBe(`/v1/quality/requests/${requestId}/assignment`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify(command));
  });

  it('#1821 TC4 gives back the refusal of an assignment made from an old version', async () => {
    const refusal = { code: 'WRITE-003', message: 'This record changed.' };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply(refusal, 409));

    expect(await httpQualityApi(fetchImpl).assign(command)).toMatchObject({
      ok: false,
      failure: { code: 'WRITE-003' },
    });
  });
});
