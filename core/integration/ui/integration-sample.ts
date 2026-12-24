import type {
  Connection,
  ConnectionTest,
  Health,
  OutboundRecordKind,
  UnitMappings,
} from '@loomtiq/contracts';
import type { Adapter } from './integration-api';

export function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const integrationSampleIds = {
  healthyConnection: sampleId(50, 1),
  failingConnection: sampleId(50, 2),
  newConnection: sampleId(50, 3),
  firstBranch: sampleId(51, 1),
  secondBranch: sampleId(51, 2),
  person: sampleId(52, 1),
} as const;

type SampleRow = Health['rows'][number];

const healthyRow: SampleRow = {
  connection: { id: integrationSampleIds.healthyConnection, name: 'First system' },
  adapterKey: 'file',
  branch: { id: integrationSampleIds.firstBranch, code: 'B-01' },
  paused: false,
  sentLast24h: 1204,
  openErrors: 0,
  lastSentAt: '2026-12-01T10:42:00.000Z',
  flows: [
    {
      flowKey: 'goods_receipt',
      health: 'healthy',
      sentLast24h: 1180,
      openErrors: 0,
      lastSentAt: '2026-12-01T10:42:00.000Z',
    },
    {
      flowKey: 'transfer',
      health: 'healthy',
      sentLast24h: 24,
      openErrors: 0,
      lastSentAt: '2026-12-01T10:05:00.000Z',
    },
  ],
};

/** Open errors, a paused flow and one that is off. */
const failingRow: SampleRow = {
  connection: { id: integrationSampleIds.failingConnection, name: 'Second system' },
  adapterKey: 'file',
  branch: { id: integrationSampleIds.secondBranch, code: 'B-02' },
  paused: false,
  sentLast24h: 69,
  openErrors: 14,
  lastSentAt: '2026-12-01T10:38:00.000Z',
  flows: [
    {
      flowKey: 'goods_receipt',
      health: 'errors',
      sentLast24h: 69,
      openErrors: 12,
      lastSentAt: '2026-12-01T10:38:00.000Z',
    },
    {
      flowKey: 'production_issue',
      health: 'paused',
      sentLast24h: 0,
      openErrors: 2,
      lastSentAt: '2026-11-30T17:10:00.000Z',
    },
    {
      flowKey: 'adjustment',
      health: 'off',
      sentLast24h: 0,
      openErrors: 0,
      lastSentAt: null,
    },
  ],
};

export const healthSample: Health = { rows: [healthyRow, failingRow] };

/** A folder adapter that takes every flow but the status change, so one flow shows as not supported. */
export const sampleAdapter: Adapter = {
  adapterKey: 'file',
  labelKey: 'integration.adapter.file.label',
  capabilities: {
    documentScope: 'whole_document',
    lookupByReference: true,
    returnsDocumentNumber: false,
    reverses: true,
    transferAsPurchaseOrder: false,
    dryRun: false,
    flows: ['goods_receipt', 'production_issue', 'transfer', 'adjustment'],
  },
  settingFields: [
    {
      key: 'folder',
      labelKey: 'integration.adapter.file.folder',
      hintKey: 'integration.adapter.file.folder_hint',
      kind: 'text',
      choices: [],
      required: true,
    },
    {
      key: 'format',
      labelKey: 'integration.adapter.file.format',
      hintKey: null,
      kind: 'choice',
      choices: ['json', 'csv'],
      required: true,
    },
  ],
};

const sampleSetup: Pick<
  Connection,
  | 'version'
  | 'adapterKey'
  | 'state'
  | 'sandbox'
  | 'retryWaitsMinutes'
  | 'sendsInParallelMax'
  | 'adapterTimeoutSeconds'
> = {
  version: 3,
  adapterKey: 'file',
  state: 'active',
  sandbox: false,
  retryWaitsMinutes: [5, 15, 60],
  sendsInParallelMax: 1,
  adapterTimeoutSeconds: 90,
};

/** Every flow the sample adapter takes, each with the state given; the rest are off. */
export function sampleFlows(
  states: Partial<Record<OutboundRecordKind, 'on' | 'paused'>>,
): Connection['flows'] {
  return sampleAdapter.capabilities.flows.map((flowKey) => ({
    flowKey,
    state: states[flowKey] ?? 'off',
    switchedOnAt: states[flowKey] === undefined ? null : '2026-11-04T06:00:00.000Z',
  }));
}

/** The connections of the health sample as the setup screen reads them. */
export const connectionSamples: readonly Connection[] = [
  {
    ...sampleSetup,
    connectionId: integrationSampleIds.healthyConnection,
    name: 'First system',
    branch: healthyRow.branch,
    settings: { folder: 'first/outbound', format: 'json' },
    unitMappingsVersion: 2,
    flows: sampleFlows({ goods_receipt: 'on', transfer: 'on' }),
  },
  {
    ...sampleSetup,
    connectionId: integrationSampleIds.failingConnection,
    name: 'Second system',
    branch: failingRow.branch,
    settings: { folder: 'second/outbound', format: 'csv' },
    unitMappingsVersion: 0,
    flows: sampleFlows({ goods_receipt: 'on', production_issue: 'paused' }),
  },
];

export const samplePerson = { id: integrationSampleIds.person, name: 'Sample person' };

/** The set of the first sample connection: its version is that connection's `unitMappingsVersion`. */
export const unitMappingsSample: UnitMappings = {
  connectionId: integrationSampleIds.healthyConnection,
  version: 2,
  savedBy: samplePerson,
  savedAt: '2026-11-20T09:30:00.000Z',
  rows: [
    { unit: 'KGM', externalUnitCode: 'KG', decimals: 2 },
    { unit: 'MTR', externalUnitCode: 'M', decimals: 2 },
    { unit: 'H87', externalUnitCode: 'PCS', decimals: 0 },
  ],
};

export const connectionTestSample: ConnectionTest = {
  testedAt: '2026-12-01T10:20:00.000Z',
  steps: [
    { key: 'folder', result: 'ok', message: null },
    { key: 'write', result: 'failed', message: 'The folder first/outbound cannot be written to.' },
  ],
};
