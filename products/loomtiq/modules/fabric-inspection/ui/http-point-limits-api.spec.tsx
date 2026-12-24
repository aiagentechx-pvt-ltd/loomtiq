import { describe, expect, it, vi } from 'vitest';
import { httpPointLimitsApi } from './http-point-limits-api';
import { sampleOwnLimits, samplePackLimits } from './point-limits.sample';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const saveCommand = { commandId, limits: { unit_pass: '24' }, version: null };

function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe('the point limits client', () => {
  it('#1222 TC17 reads the limits of one standard', async () => {
    const fetchImpl = answering(200, { ['data']: samplePackLimits });
    await expect(httpPointLimitsApi(fetchImpl).read('four_point_woven')).resolves.toEqual(
      samplePackLimits,
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/standard-limits/four_point_woven');
  });

  it('#1222 TC17 fails a read the server did not answer', async () => {
    await expect(httpPointLimitsApi(answering(500, {})).standards()).rejects.toThrow(
      'The point limits could not be loaded.',
    );
  });

  it('#1222 TC17 posts a save and returns the limits that were stored', async () => {
    const fetchImpl = answering(200, { ['data']: sampleOwnLimits });
    await expect(
      httpPointLimitsApi(fetchImpl).save('four_point_woven', saveCommand),
    ).resolves.toEqual({ ok: true, result: sampleOwnLimits });
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify(saveCommand),
    });
  });

  it('#1222 TC17 returns a refusal with the limit it is about', async () => {
    const failure = {
      code: 'WRITE-001',
      message: 'The values are not valid.',
      fields: [{ field: 'limits.unit_pass', message: 'Not above the band before.' }],
    };
    const outcome = await httpPointLimitsApi(answering(400, failure)).save(
      'four_point_woven',
      saveCommand,
    );
    expect(outcome).toMatchObject({ ok: false, failure });
  });

  it('#1222 TC17 posts a clear to its own route', async () => {
    const fetchImpl = answering(200, { ['data']: { ...sampleOwnLimits, validTo: '2026-12-24' } });
    await httpPointLimitsApi(fetchImpl).clear('four_point_woven', { commandId, version: 3 });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/standard-limits/four_point_woven/clear');
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
  });
});
