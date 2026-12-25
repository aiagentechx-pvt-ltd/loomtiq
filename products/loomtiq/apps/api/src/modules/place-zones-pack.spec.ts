import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apparelEditionAt } from './edited-pack-support';
import { DEFAULT_EDITION } from './edition';
import { loadPlaceZones } from './pack-source';
import { loadPlaceZoneLabels } from './place-zone-labels';
import { buildModulePorts } from './ports';

const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

describe('#932 place zones at start-up', () => {
  it('#932 TC3 a zone with an unknown status stops the load, naming the file and the status', () => {
    const packRoot = mkdtempSync(join(tmpdir(), 'place-zones-bad-status-'));
    try {
      cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
      writeFileSync(
        join(packRoot, 'inventory', 'place-zones.json'),
        JSON.stringify({
          zones: [{ key: 'general', messageKey: 'pack.apparel.zone.general', statuses: ['dusty'] }],
        }),
      );
      expect(() => loadPlaceZones(packRoot)).toThrow(/place-zones\.json.*"dusty"/);
      expect(() =>
        buildModulePorts({
          db: {} as never,
          resolver: noOneResolves,
          edition: apparelEditionAt(packRoot),
        }),
      ).toThrow(/place-zones\.json.*"dusty"/);
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });

  it('#936 TC1 each zone of the apparel pack has its English word for the zones read', () => {
    const zones = loadPlaceZones();
    if (zones === undefined) {
      throw new Error('The apparel pack should list place zones.');
    }

    expect(loadPlaceZoneLabels(zones)).toEqual({
      general: 'General stock',
      quarantine: 'Quarantine',
    });
  });
});
