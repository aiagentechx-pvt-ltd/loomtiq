import { describe, expect, it, vi } from 'vitest';
import { placeRuleErrors, placeRulePaths } from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { httpPlaceRuleApi } from './http-place-rule-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const placeId = '0199b2a0-7c31-7abc-8def-000000000002';
const unitId = '0199b2a0-7c31-7abc-8def-000000000003';
const secondUnitId = '0199b2a0-7c31-7abc-8def-000000000004';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function dataEnvelope(payload: unknown) {
  return { ['data']: payload };
}

const command = {
  commandId,
  locationId: placeId,
  expectedVersion: null,
  zoneKey: 'general',
  capacityUnits: 4,
};

describe('place rule client', () => {
  it('#931 TC2 reads the rules from the contract path and parses their zone and capacity', async () => {
    const row = {
      locationId: placeId,
      code: 'A-01',
      name: 'Bin A-01',
      path: 'A-01',
      zoneKey: 'general',
      capacityUnits: 4,
      version: 2,
    };
    const fetchImpl = vi.fn().mockResolvedValue(reply(dataEnvelope({ rows: [row] })));

    const list = await httpPlaceRuleApi(fetchImpl).list();

    expect(list.rows).toEqual([row]);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(placeRulePaths.rules);
  });

  it('#931 TC1 posts the rule command to the contract path and returns the stored version', async () => {
    const saved = { commandId, locationId: placeId, version: 1 };
    const fetchImpl = vi.fn().mockResolvedValue(reply(dataEnvelope(saved)));

    const result = await httpPlaceRuleApi(fetchImpl).save(command);

    expect(result).toEqual(saved);
    const [path, init] = fetchImpl.mock.calls[0] ?? [];
    expect(path).toBe(placeRulePaths.rules);
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify(command) });
  });

  it('#931 TC1 a refused rule is an InventoryCommandFailure with its code and field', async () => {
    const refusal = {
      code: placeRuleErrors.zoneUnknown.code,
      message: placeRuleErrors.zoneUnknown.message,
      fields: [{ field: 'zoneKey', message: placeRuleErrors.zoneUnknown.message }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(reply(refusal, 422));

    const failure = await httpPlaceRuleApi(fetchImpl)
      .save(command)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(InventoryCommandFailure);
    expect(failure).toMatchObject({ code: placeRuleErrors.zoneUnknown.code, field: 'zoneKey' });
  });

  it('#931 TC3 asks for suggestions with the units and places to skip joined by commas', async () => {
    const suggestion = { handlingUnitId: unitId, place: null, noPlace: 'nothing_free' };
    const fetchImpl = vi.fn().mockResolvedValue(reply(dataEnvelope([suggestion])));

    const suggestions = await httpPlaceRuleApi(fetchImpl).suggest({
      handlingUnitIds: [unitId, secondUnitId],
      without: [placeId],
    });

    expect(suggestions).toEqual([suggestion]);
    const requested = new URL(String(fetchImpl.mock.calls[0]?.[0]), 'http://host');
    expect(requested.pathname).toBe(placeRulePaths.suggestions);
    expect(requested.searchParams.get('handlingUnitIds')).toBe(`${unitId},${secondUnitId}`);
    expect(requested.searchParams.get('without')).toBe(placeId);
  });

  it('#931 TC3 a refused suggestion read says so instead of returning nothing', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ code: 'WRITE-001' }, 400));

    await expect(
      httpPlaceRuleApi(fetchImpl).suggest({ handlingUnitIds: [unitId], without: [] }),
    ).rejects.toThrow('The put-away suggestions could not be loaded.');
  });

  it('#936 TC1 reads the zones from the contract path with their words and statuses', async () => {
    const zone = { key: 'general', label: 'General stock', statuses: ['available'] };
    const fetchImpl = vi.fn().mockResolvedValue(reply(dataEnvelope({ zones: [zone] })));

    const list = await httpPlaceRuleApi(fetchImpl).zones();

    expect(list.zones).toEqual([zone]);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(placeRulePaths.zones);
  });

  it('#933 TC16 reads a page of the places with no zone from the contract path', async () => {
    const place = {
      locationId: placeId,
      code: 'A-01',
      name: 'Bin A-01',
      path: 'A-01',
      zoneKey: null,
      capacityUnits: 4,
      version: null,
    };
    const page = { rows: [place], nextPageToken: 'page-3' };
    const fetchImpl = vi.fn().mockResolvedValue(reply(dataEnvelope(page)));

    const read = await httpPlaceRuleApi(fetchImpl).withoutZone({
      pageSize: 50,
      pageToken: 'page-2',
    });

    expect(read).toEqual(page);
    const requested = new URL(String(fetchImpl.mock.calls[0]?.[0]), 'http://host');
    expect(requested.pathname).toBe(placeRulePaths.withoutZone);
    expect(requested.searchParams.get('pageToken')).toBe('page-2');
  });

  it('#936 TC1 a refused zone read says so instead of returning no zones', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ code: 'AUTH-005' }, 403));

    await expect(httpPlaceRuleApi(fetchImpl).zones()).rejects.toThrow(
      'The place zones could not be loaded.',
    );
  });
});
