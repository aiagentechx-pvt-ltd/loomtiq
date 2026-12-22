import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { placeZonesPackSchema, zoneTakesStatuses } from '../domain';

const packRoot = join(__dirname, '../../../packs/industry/apparel');

function readPackFile(path: string): unknown {
  return JSON.parse(readFileSync(join(packRoot, path), 'utf8'));
}

const apparelZones = placeZonesPackSchema.parse(readPackFile('inventory/place-zones.json'));
const englishMessages = z.record(z.string(), z.string()).parse(readPackFile('i18n/en.json'));

describe('apparel pack place zones', () => {
  it('RCK-03 TC1 gives every zone an English text', () => {
    for (const zone of apparelZones.zones) {
      expect(englishMessages[zone.messageKey]).toBeTruthy();
    }
  });

  it('RCK-03 TC2 lets general take available and quarantine take hold, blocked and damaged', () => {
    const statuses = (key: string) => apparelZones.zones.find((zone) => zone.key === key)?.statuses;
    expect(statuses('general')).toEqual(['available']);
    expect(statuses('quarantine')).toEqual(['quality_hold', 'blocked', 'damaged']);
    expect(zoneTakesStatuses(apparelZones.zones, 'general', ['quality_hold'])).toBe(false);
    expect(zoneTakesStatuses(apparelZones.zones, 'quarantine', ['blocked', 'damaged'])).toBe(true);
  });
});
