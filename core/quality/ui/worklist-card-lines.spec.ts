import { describe, expect, it } from 'vitest';
import { inspectionRequestStates, type WorklistRow } from '@loomtiq/contracts';
import { MemoryQualityReadApi } from './memory-quality-read-api';
import { inspectionPercent, worklistCardLines } from './worklist-card-lines';

const SAMPLE_PAGE_SIZE = 100;

async function sampleRowIn(state: WorklistRow['state']): Promise<WorklistRow> {
  const page = await new MemoryQualityReadApi().worklist({ pageSize: SAMPLE_PAGE_SIZE });
  const row = page.rows.find((candidate) => candidate.state === state);
  if (!row) {
    throw new Error(`The sample has no ${state} request.`);
  }
  return row;
}

/** A card in `state` with every fact a card can show. */
async function fullRowIn(state: WorklistRow['state']): Promise<WorklistRow> {
  return {
    ...(await sampleRowIn('in_progress')),
    state,
    supplier: {
      id: '0199b2a0-7c31-7abc-8def-030000000001',
      code: 'SUP-001',
      name: 'First Supplier',
    },
    place: {
      locationId: '0199b2a0-7c31-7abc-8def-060000000010',
      code: 'INS-01',
      name: 'Inspection area',
    },
    unitCount: 3,
    inspection: { unitsFinished: 1, unitsTotal: 3 },
  };
}

describe('worklist card lines', () => {
  it('#2076 TC1 TC2 ends with the request a further round follows, and only then', async () => {
    const row = await sampleRowIn('ready');
    expect(worklistCardLines(row, 'Incoming', 'INSP-00003').at(-1)).toEqual({
      key: 'quality.worklist.round.follows',
      values: { number: 'INSP-00003' },
      muted: true,
    });
    expect(worklistCardLines(row, 'Incoming').map((line) => line.key)).not.toContain(
      'quality.worklist.round.follows',
    );
  });

  it('#1821 TC1 names who has the request on a muted line, and only the inspector once started', async () => {
    const assignee = { id: '0199b2a0-7c31-7abc-8def-050000000002', name: 'Sample Lead' };
    const given = { ...(await sampleRowIn('ready')), assignee };
    expect(worklistCardLines(given, 'Incoming').at(-1)).toEqual({
      key: 'quality.card.assignee',
      values: { name: 'Sample Lead' },
      muted: true,
    });
    const started = { ...(await sampleRowIn('in_progress')), assignee };
    expect(worklistCardLines(started, 'Incoming').map((line) => line.key)).not.toContain(
      'quality.card.assignee',
    );
  });

  it('INS-U3 TC5 #1017 TC2 lists kind with lot and quantity, then item and supplier on one line, then place', async () => {
    const row: WorklistRow = {
      ...(await sampleRowIn('ready')),
      place: {
        locationId: '0199b2a0-7c31-7abc-8def-060000000010',
        code: 'INS-01',
        name: 'Inspection area',
      },
    };

    const lines = worklistCardLines(row, 'Incoming');

    expect(lines.map((line) => line.key)).toEqual([
      'quality.card.typeOrKindLot',
      'quality.card.itemAndSupplier',
      'quality.place.at',
    ]);
    expect(lines[0]?.values).toMatchObject({ lead: 'Incoming', lot: row.lot.code });
    expect(lines[1]?.values).toEqual({
      code: row.item.code,
      name: row.item.name,
      supplier: row.supplier?.name,
    });
    expect(lines[0]?.muted).toBe(false);
    expect(lines.slice(1).every((line) => line.muted)).toBe(true);
  });

  it('#1001 TC8 leads with the standard label once an inspection has started', async () => {
    const started: WorklistRow = {
      ...(await sampleRowIn('in_progress')),
      inspectionStandard: { code: 'standard_a', label: 'Standard A' },
    };

    expect(worklistCardLines(started, 'Incoming')[0]?.values).toMatchObject({ lead: 'Standard A' });
    expect(worklistCardLines(await sampleRowIn('ready'), 'Incoming')[0]?.values).toMatchObject({
      lead: 'Incoming',
    });
  });

  it('#1643 TC6 leads with every lot of a request that covers several', async () => {
    const quantity = { value: '1', unit: 'KG' };
    const lots = [
      { code: 'LOT-A', quantity, handlingUnitCodes: ['UNIT-1'] },
      { code: 'LOT-B', quantity, handlingUnitCodes: ['UNIT-2'] },
    ];

    const lines = worklistCardLines({ ...(await sampleRowIn('ready')), lots }, 'Incoming');

    expect(lines[0]?.values).toMatchObject({ lot: 'LOT-A, LOT-B' });
  });

  it('INS-U3 TC5 leaves out a missing supplier and a missing place', async () => {
    const row: WorklistRow = { ...(await sampleRowIn('ready')), supplier: null, place: null };

    expect(worklistCardLines(row, 'Incoming').map((line) => line.key)).toEqual([
      'quality.card.typeOrKindLot',
      'quality.card.item',
    ]);
  });

  it('INS-U3 TC5 adds the inspector and the progress line only for in progress', async () => {
    const started = await sampleRowIn('in_progress');
    const keysOf = (row: WorklistRow) => worklistCardLines(row, 'Incoming').map((line) => line.key);

    expect(keysOf(started)).toContain('quality.card.progressNotRecorded');
    expect(keysOf(started).slice(-2)).toEqual([
      'quality.card.progressNotRecorded',
      'quality.card.inspector',
    ]);
    expect(keysOf({ ...started, inspector: null })).not.toContain('quality.card.inspector');
    expect(keysOf({ ...started, state: 'awaiting_decision' })).not.toContain(
      'quality.card.progressNotRecorded',
    );
    expect(keysOf({ ...started, state: 'awaiting_decision' })).not.toContain(
      'quality.card.inspector',
    );
  });

  it('QUA-U5 TC1 adds a muted units line when the request covers handling units', async () => {
    const row: WorklistRow = { ...(await sampleRowIn('ready')), unitCount: 3 };

    const unitsLine = worklistCardLines(row, 'Incoming').find(
      (line) => line.key === 'quality.card.units',
    );

    expect(unitsLine).toEqual({ key: 'quality.card.units', values: { count: 3 }, muted: true });
  });

  it('QUA-U5 TC1 has no units line without a unit count', async () => {
    const row = await sampleRowIn('ready');

    expect(worklistCardLines(row, 'Incoming').map((line) => line.key)).not.toContain(
      'quality.card.units',
    );
  });

  it('#956 TC3 shows how many units are inspected on an in-progress card', async () => {
    const row: WorklistRow = {
      ...(await sampleRowIn('in_progress')),
      inspection: { unitsFinished: 3, unitsTotal: 40 },
    };

    const lines = worklistCardLines(row, 'Incoming');

    expect(lines).toContainEqual({
      key: 'quality.card.inspected',
      values: { finished: 3, total: 40 },
      muted: true,
    });
    expect(lines.map((line) => line.key)).not.toContain('quality.card.progressNotRecorded');
  });

  it.each(inspectionRequestStates)(
    '#1017 TC3 shows at most four lines on a full %s card',
    async (state) => {
      expect(worklistCardLines(await fullRowIn(state), 'Incoming').length).toBeLessThanOrEqual(4);
    },
  );

  it.each([
    ['needs_standard', true],
    ['requested', true],
    ['ready', true],
    ['in_progress', false],
    ['awaiting_decision', false],
    ['decided', false],
  ] as const)('#1017 TC4 shows the place on a %s card: %s', async (state, isShown) => {
    const keys = worklistCardLines(await fullRowIn(state), 'Incoming').map((line) => line.key);

    expect(keys.includes('quality.place.at')).toBe(isShown);
  });

  it('#956 TC3 fills the bar by the share of units finished, and not at all without progress', () => {
    expect(inspectionPercent({ unitsFinished: 3, unitsTotal: 40 })).toBe(7);
    expect(inspectionPercent({ unitsFinished: 40, unitsTotal: 40 })).toBe(100);
    expect(inspectionPercent(undefined)).toBe(0);
  });
});
