import { describe, expect, it, vi } from 'vitest';
import { labellingErrors, labellingPaths } from '@loomtiq/contracts';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { printers, PRINTER_ON_ID, SUBJECT_ID } from './labelling-fixtures';

const COMMAND_ID = '0191a0a0-0000-7000-8000-0000000000e1';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('PRT-11 http labelling api', () => {
  it('PRT-11 reads the printers and the first page of jobs from their contract paths', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: printers }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [], nextPageToken: '50' } }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpLabellingApi(fetchImpl);

    expect(await api.listPrinters()).toHaveLength(2);
    expect((await api.listJobs({ pageToken: '50' })).nextPageToken).toBe('50');
    await expect(api.listPrinters()).rejects.toThrow();
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      labellingPaths.printers,
      `${labellingPaths.jobs}?pageToken=50`,
      labellingPaths.printers,
    ]);
  });

  it('PRT-11 sends a print to its path and returns a refusal as a failure', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(labellingErrors.printerUnreachable, 422));
    const api = httpLabellingApi(fetchImpl);

    const outcome = await api.print({
      commandId: COMMAND_ID,
      printerId: PRINTER_ON_ID,
      kind: 'pallet',
      copies: 1,
      subjects: [{ kind: 'handling_unit', id: SUBJECT_ID }],
    });

    expect(outcome).toEqual({
      ok: false,
      failure: expect.objectContaining({ code: 'printer_unreachable' }),
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(labellingPaths.print);
  });
});
