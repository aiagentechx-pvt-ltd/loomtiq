import type { Health } from '@loomtiq/contracts';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const integrationSampleIds = {
  healthyConnection: sampleId(50, 1),
  failingConnection: sampleId(50, 2),
  firstBranch: sampleId(51, 1),
  secondBranch: sampleId(51, 2),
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
      openErrors: 14,
      lastSentAt: '2026-12-01T10:38:00.000Z',
    },
    {
      flowKey: 'production_issue',
      health: 'paused',
      sentLast24h: 0,
      openErrors: 0,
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
