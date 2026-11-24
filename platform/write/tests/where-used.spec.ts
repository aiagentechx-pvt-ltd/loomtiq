import type { AppDatabase } from '@loomtiq/db';
import {
  WHERE_USED_MAX_SAMPLE,
  WhereUsedRegistry,
  collectWhereUsed,
  whereUsedItems,
  type WhereUsedProvider,
} from '../src';

const tx = {} as AppDatabase;

describe('where-used registry', () => {
  const block = provider({ id: 'probe.block', severity: 'block', count: 2 });

  it('ignores the same definition and rejects a different one', () => {
    const registry = new WhereUsedRegistry();
    registry.register([block]);
    registry.register([block]);
    expect(registry.forSubject({ module: 'org', entity: 'organisation' })).toHaveLength(1);
    expect(() => registry.register([{ ...block, severity: 'warn' }])).toThrow(
      /probe\.block is already registered/,
    );
  });

  it('drops a zero count, truncates the sample, and keeps block and warn rows', async () => {
    const registry = new WhereUsedRegistry();
    const sample = Array.from({ length: 8 }, (_, index) => ({
      id: `use-${index}`,
      label: `Use ${index}`,
    }));
    registry.register([
      provider({ id: 'probe.none', severity: 'block', count: 0 }),
      provider({ id: 'probe.block', severity: 'block', count: 8, sample }),
      provider({ id: 'probe.warn', severity: 'warn', count: 1, message: 'Shift is open.' }),
      provider({
        id: 'probe.other',
        severity: 'block',
        count: 4,
        subjects: [{ module: 'org', entity: 'company' }],
      }),
    ]);
    const hits = await collectWhereUsed(tx, registry, {
      module: 'org',
      entity: 'organisation',
      id: 'organisation-1',
    });
    expect(hits.map((hit) => hit.providerId)).toEqual(['probe.block', 'probe.warn']);
    expect(hits[0]?.sample).toHaveLength(5);
    expect(whereUsedItems(hits)).toEqual([
      { key: 'organisation-1:probe.block', label: 'in use' },
      { key: 'organisation-1:probe.warn', label: 'Shift is open.' },
    ]);
  });

  it('clamps the sample to the hard maximum', async () => {
    const seen: number[] = [];
    const registry = new WhereUsedRegistry();
    registry.register([
      provider({
        id: 'probe.block',
        severity: 'block',
        count: 1,
        onLookup: (sampleLimit) => seen.push(sampleLimit),
      }),
    ]);
    await collectWhereUsed(
      tx,
      registry,
      { module: 'org', entity: 'organisation', id: 'organisation-1' },
      WHERE_USED_MAX_SAMPLE + 10,
    );
    expect(seen).toEqual([WHERE_USED_MAX_SAMPLE]);
    await expect(
      collectWhereUsed(
        tx,
        registry,
        { module: 'org', entity: 'organisation', id: 'organisation-1' },
        0,
      ),
    ).rejects.toThrow(/sampleLimit/);
  });

  it('fails the check when a provider throws', async () => {
    const registry = new WhereUsedRegistry();
    registry.register([
      {
        ...block,
        lookup: () => Promise.reject(new Error('probe failed')),
      },
    ]);
    await expect(
      collectWhereUsed(tx, registry, {
        module: 'org',
        entity: 'organisation',
        id: 'organisation-1',
      }),
    ).rejects.toThrow('probe failed');
  });
});

function provider(input: {
  id: string;
  severity: 'block' | 'warn';
  count: number;
  message?: string;
  sample?: readonly { id: string; label: string }[];
  subjects?: readonly { module: string; entity: string }[];
  onLookup?: (sampleLimit: number) => void;
}): WhereUsedProvider {
  return {
    id: input.id,
    module: 'probe',
    subjects: input.subjects ?? [{ module: 'org', entity: 'organisation' }],
    severity: input.severity,
    lookup: ({ sampleLimit }) => {
      input.onLookup?.(sampleLimit);
      return Promise.resolve({
        count: input.count,
        sample: input.sample ?? [{ id: 'use-1', label: 'Use 1' }],
        message: input.message ?? 'in use',
      });
    },
  };
}
