import { describe, expect, it, vi } from 'vitest';
import { inspectionMoveErrors, type DecideDispositionInput } from '@loomtiq/contracts';
import {
  httpQualityApi,
  MemoryQualityReadApi,
  readyRequestFindingsSample,
  readyRequestSample,
} from '@loomtiq/quality/ui';

const commandId = '0199b2a0-7c31-7abc-8def-000000000010';
const decision = {
  commandId,
  requestId: readyRequestSample.requestId,
  expectedRequestVersion: 1,
  action: 'release',
  reason: null,
  unitActions: [],
} satisfies DecideDispositionInput;

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http quality api', () => {
  it('QA-T01b TC6 reads the worklist and one request from the contract paths', async () => {
    const page = await new MemoryQualityReadApi().worklist({ pageSize: 2 });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: page }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: readyRequestSample }));
    const api = httpQualityApi(fetchImpl);
    expect((await api.worklist({ pageSize: 2, state: 'ready' })).rows).toHaveLength(2);
    expect((await api.request(readyRequestSample.requestId))?.number).toBe('INSP-00001');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/worklist?pageSize=2&state=ready');
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `/v1/quality/requests/${readyRequestSample.requestId}`,
    );
  });

  it('RCV-T12 TC4 reads the findings from the contract path and parses them', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: readyRequestFindingsSample }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpQualityApi(fetchImpl);
    const found = await api.findings(readyRequestSample.requestId);
    expect(found.rows[0]?.difference.value).toBe('-0.8');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/quality/requests/${readyRequestSample.requestId}/findings`,
    );
    await expect(api.findings(readyRequestSample.requestId)).rejects.toThrow();
  });

  it('QA-T01b TC6 answers null for an unknown request and throws for a failed read', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpQualityApi(fetchImpl);
    expect(await api.request('x')).toBeNull();
    await expect(api.request('x')).rejects.toThrow();
  });

  it('QA-T01b TC6 posts a decision, and returns the code and message of a refusal', async () => {
    const result = {
      commandId,
      dispositionId: '0199b2a0-7c31-7abc-8def-000000000011',
      version: 1,
      state: 'posted',
      movementId: '0199b2a0-7c31-7abc-8def-000000000012',
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: result }));
    fetchImpl.mockResolvedValueOnce(
      reply(
        { code: 'request_not_ready', message: 'The request is not waiting for a decision.' },
        400,
      ),
    );
    const api = httpQualityApi(fetchImpl);
    expect(await api.decide(decision)).toEqual({
      ok: true,
      result: { ...result, followUpRequestId: null },
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/quality/requests/${readyRequestSample.requestId}/disposition`,
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(await api.decide(decision)).toEqual({
      ok: false,
      failure: { code: 'request_not_ready', message: 'The request is not waiting for a decision.' },
    });
  });

  it('INS-T06 TC5 posts a move to its path, and returns the server message of a refusal', async () => {
    const move = {
      commandId,
      businessDate: '2026-12-01',
      requestId: readyRequestSample.requestId,
      expectedRequestVersion: 1,
      toLocationId: '0199b2a0-7c31-7abc-8def-060000000001',
    };
    const result = {
      commandId,
      requestId: move.requestId,
      version: 2,
      state: 'ready',
      movementId: '0199b2a0-7c31-7abc-8def-000000000013',
    };
    const refusal = inspectionMoveErrors.notInspectionPlace;
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: result }));
    fetchImpl.mockResolvedValueOnce(reply({ ...refusal, code: 'WRITE-001' }, 422));
    const api = httpQualityApi(fetchImpl);
    expect(await api.moveToInspection(move)).toEqual({ ok: true, result });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/quality/requests/${move.requestId}/move-to-inspection`,
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(await api.moveToInspection(move)).toEqual({
      ok: false,
      failure: { code: 'WRITE-001', message: refusal.message },
    });
  });

  it('#967 TC4 throws for an answer that does not judge the command', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response('<html></html>', { status: 504 }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'AUTH-007', message: 'Session ended.' }, 401));
    const api = httpQualityApi(fetchImpl);

    await expect(api.decide(decision)).rejects.toMatchObject({ outcome: 'unknown' });
    await expect(api.decide(decision)).rejects.toMatchObject({ outcome: 'notJudged' });
  });

  it('#1006 TC2 posts a receipt result to its path', async () => {
    const receipt = readyRequestSample.receipt;
    if (receipt === undefined) {
      throw new Error('The sample request needs a receipt.');
    }
    const body = {
      commandId,
      receipt,
      verdict: 'pass' as const,
      reasonCode: null,
      note: null,
    };
    const result = { commandId, receiptResultId: commandId, verdict: 'pass' as const };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: result }));
    const api = httpQualityApi(fetchImpl);
    expect(await api.recordReceiptResult(body)).toEqual({ ok: true, result });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/receipt-results');
  });

  it('#1006 TC3 posts a receipt rejection to its path', async () => {
    const receipt = readyRequestSample.receipt;
    if (receipt === undefined) {
      throw new Error('The sample request needs a receipt.');
    }
    const body = {
      commandId,
      receipt,
      reasonCode: 'quality_reject',
      note: null,
    };
    const result = { commandId, rejected: [], skipped: [] };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: result }));
    const api = httpQualityApi(fetchImpl);
    expect(await api.rejectReceipt(body)).toEqual({ ok: true, result });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/receipt-rejections');
  });

  it('#1006 TC7 sends the receipt filter as query parameters', async () => {
    const receipt = readyRequestSample.receipt;
    if (receipt === undefined) {
      throw new Error('The sample request needs a receipt.');
    }
    const query = {
      pageSize: 2,
      receiptModule: receipt.module,
      receiptType: receipt.type,
      receiptId: receipt.id,
    };
    const page = await new MemoryQualityReadApi().worklist(query);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: page }));
    await httpQualityApi(fetchImpl).worklist(query);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      '/v1/quality/worklist?pageSize=2&receiptModule=purchasing&receiptType=goods_receipt&receiptId=GR-SAMPLE-1',
    );
  });

  it('QA-T01b TC6 rejects a reply that fails the schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { commandId } }));
    await expect(httpQualityApi(fetchImpl).decide(decision)).rejects.toThrow();
  });
});
