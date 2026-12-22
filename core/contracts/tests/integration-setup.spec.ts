import { describe, expect, it } from 'vitest';
import * as contracts from '../src';
import { outboundRecordKinds } from '../src/integration-records';
import {
  adaptersSchema,
  createConnectionSchema,
  editConnectionSchema,
  saveUnitMappingsSchema,
  switchFlowSchema,
} from '../src/integration-setup';

const idOf = (n: number) => `0199b2a0-7c31-7abc-8def-${String(n).padStart(12, '0')}`;
const commandId = idOf(1);
const connectionId = idOf(2);

const create = {
  commandId,
  name: 'Main folder',
  adapterKey: 'file',
  settings: { folder: 'out' },
  sandbox: true,
};
const edit = {
  commandId,
  connectionId,
  version: 1,
  name: 'Main folder',
  settings: {},
  sandbox: false,
  retryWaitsMinutes: [5],
  sendsInParallelMax: 1,
  adapterTimeoutSeconds: 60,
};
const mapping = {
  commandId,
  connectionId,
  basedOnVersion: 0,
  rows: [{ unit: 'KGM', externalUnitCode: 'KG', decimals: 3 }],
};
const manySettings = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`key_${index}`, 'v']));

describe('integration setup contract', () => {
  it('INT-T03 TC1 fills the retry waits, parallel sends and timeout when the body omits them', () => {
    const parsed = createConnectionSchema.parse(create);
    expect(parsed.retryWaitsMinutes).toEqual([5, 15, 60]);
    expect(parsed.sendsInParallelMax).toBe(1);
    expect(parsed.adapterTimeoutSeconds).toBe(60);
  });

  const bad = [
    ['an empty name', { ...create, name: '  ' }, ['name']],
    ['an 81-character name', { ...create, name: 'a'.repeat(81) }, ['name']],
    ['a setting key Folder', { ...create, settings: { Folder: 'x' } }, ['settings', 'Folder']],
    [
      'a 501-character value',
      { ...create, settings: { folder: 'a'.repeat(501) } },
      ['settings', 'folder'],
    ],
    ['21 settings', { ...create, settings: manySettings(21) }, ['settings']],
    ['a wait of 0', { ...create, retryWaitsMinutes: [0] }, ['retryWaitsMinutes', 0]],
    ['a wait of 1441', { ...create, retryWaitsMinutes: [1441] }, ['retryWaitsMinutes', 0]],
    ['six waits', { ...create, retryWaitsMinutes: [1, 2, 3, 4, 5, 6] }, ['retryWaitsMinutes']],
    ['sends in parallel 11', { ...create, sendsInParallelMax: 11 }, ['sendsInParallelMax']],
    ['an adapter timeout of 4', { ...create, adapterTimeoutSeconds: 4 }, ['adapterTimeoutSeconds']],
    [
      'an adapter timeout of 601',
      { ...create, adapterTimeoutSeconds: 601 },
      ['adapterTimeoutSeconds'],
    ],
    [
      'a command id that is not UUIDv7',
      { ...create, commandId: '0199b2a0-7c31-4abc-8def-000000000001' },
      ['commandId'],
    ],
  ] as const;

  it.each(bad)('INT-T03 TC2 refuses %s', (_name, sample, path) => {
    const result = createConnectionSchema.safeParse(sample);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(path);
  });

  it('INT-T03 TC2 refuses an edit without its timeout', () => {
    const { adapterTimeoutSeconds: _omitted, ...without } = edit;
    const result = editConnectionSchema.safeParse(without);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['adapterTimeoutSeconds']);
  });

  const row = mapping.rows[0];
  const badMappings = [
    ['a repeated unit', { ...mapping, rows: [row, { ...row, externalUnitCode: 'K2' }] }, ['rows']],
    ['decimals 7', { ...mapping, rows: [{ ...row, decimals: 7 }] }, ['rows', 0, 'decimals']],
    [
      'a 21-character external code',
      { ...mapping, rows: [{ ...row, externalUnitCode: 'a'.repeat(21) }] },
      ['rows', 0, 'externalUnitCode'],
    ],
    ['basedOnVersion -1', { ...mapping, basedOnVersion: -1 }, ['basedOnVersion']],
  ] as const;

  it('INT-T03 TC3 accepts one mapping per unit', () => {
    expect(saveUnitMappingsSchema.safeParse(mapping).success).toBe(true);
  });

  it.each(badMappings)('INT-T03 TC3 refuses %s', (_name, sample, path) => {
    const result = saveUnitMappingsSchema.safeParse(sample);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(path);
  });

  it('INT-T03 TC4 refuses a flow switch for ship and accepts on, paused and off', () => {
    const base = { commandId, connectionId, flowKey: 'goods_receipt' };
    const refused = switchFlowSchema.safeParse({ ...base, flowKey: 'ship', state: 'on' });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.path).toEqual(['flowKey']);
    for (const state of ['on', 'paused', 'off']) {
      expect(switchFlowSchema.safeParse({ ...base, state }).success).toBe(true);
    }
  });

  it('INT-T03 TC5 passes an adapters list whose capabilities name all five flows', () => {
    const list = {
      rows: [
        {
          adapterKey: 'file',
          labelKey: 'integration.adapter.file',
          capabilities: {
            documentScope: 'whole_document',
            lookupByReference: true,
            returnsDocumentNumber: false,
            reverses: true,
            transferAsPurchaseOrder: false,
            dryRun: false,
            flows: [...outboundRecordKinds],
          },
          settingFields: [
            {
              key: 'folder',
              labelKey: 'integration.field.folder',
              hintKey: null,
              kind: 'text',
              choices: [],
              required: true,
            },
          ],
        },
      ],
    };
    expect(outboundRecordKinds).toHaveLength(5);
    expect(adaptersSchema.safeParse(list).success).toBe(true);
  });

  it('INT-T03 index exports the setup contract', () => {
    expect(contracts.createConnectionSchema).toBe(createConnectionSchema);
    expect(contracts.integrationSetupErrors.unitUnknown.code).toBe('unit_unknown');
  });
});
