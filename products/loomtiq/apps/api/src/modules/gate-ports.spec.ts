import { findGateVisitsOfReceipts, findNewestGateStops } from '@loomtiq/gate';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { apparelEditionAt, editedApparelPack } from './edited-pack-support';
import { DEFAULT_EDITION, type Edition } from './edition';
import { buildModulePorts } from './ports';

function portsOf(edition: Edition) {
  return buildModulePorts({
    // The ports are only built here, so nothing touches the database.
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
    edition,
  });
}

describe('gate ports', () => {
  let packRoot: string | undefined;

  afterEach(() => {
    if (packRoot !== undefined) {
      rmSync(packRoot, { recursive: true, force: true });
    }
    packRoot = undefined;
  });

  it('#2009 TC1 gives gate the stop reasons of the apparel pack, with their English words', () => {
    const { gate } = portsOf(DEFAULT_EDITION);

    expect(gate.stopReasons?.().map((reason) => reason.code)).toEqual([
      'papers_missing',
      'seal_broken',
      'not_expected',
      'outside_hours',
      'other',
    ]);
    expect(gate.stopReasonLabels?.get('papers_missing')).toBe('Papers missing');
  });

  it('#2009 TC2 starts without the topic, and lists no reason', () => {
    packRoot = editedApparelPack([]);
    rmSync(join(packRoot, 'gate', 'stop-reasons.json'));

    const { gate } = portsOf(apparelEditionAt(packRoot));

    expect(gate.stopReasons?.()).toEqual([]);
    expect(gate.stopReasonLabels?.size).toBe(0);
  });

  it('#2009 TC3 a reason listed twice stops the start, naming the file', () => {
    const file = join('gate', 'stop-reasons.json');
    packRoot = editedApparelPack([
      { file, was: '"code": "seal_broken"', now: '"code": "papers_missing"' },
    ]);
    const edition = apparelEditionAt(packRoot);

    expect(() => portsOf(edition)).toThrow(join(packRoot, file));
  });

  it('#2009 TC4 #2109 TC1 gives purchasing the reads of gate and the same words', () => {
    const { gate, purchasing } = portsOf(DEFAULT_EDITION);

    expect(purchasing.findNewestGateStops).toBe(findNewestGateStops);
    expect(purchasing.findGateVisitsOfReceipts).toBe(findGateVisitsOfReceipts);
    expect(purchasing.gateStopReasonLabels).toBe(gate.stopReasonLabels);
  });
});
