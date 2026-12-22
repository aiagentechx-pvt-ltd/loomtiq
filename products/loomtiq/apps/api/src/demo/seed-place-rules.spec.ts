import { permissionKey } from '@loomtiq/auth';
import { registeredPermissions } from '../permissions';
import { loadPlaceZones } from '../modules/pack-source';
import { NEEDED_SEED_KEYS } from './grants';
import { demoLocations, demoPlaceRules, demoRoles } from './seed-data';

const PLACE_RULE_SAVE = 'inventory.place-rule.save';
const PLACE_RULE_VIEW = 'inventory.place-rule.view';

function keysOf(roleCode: string): readonly string[] {
  return demoRoles.find((role) => role.code === roleCode)?.permissionKeys ?? [];
}

describe('#932 demo place rules', () => {
  it('#932 TC1 the demo rules name demo places and zones of the apparel pack, with a general and a quarantine zone', () => {
    const packZoneKeys = loadPlaceZones()?.zones.map((zone) => zone.key) ?? [];
    const placeCodes = demoLocations.map((location) => location.code);
    for (const rule of demoPlaceRules) {
      expect(placeCodes).toContain(rule.locationCode);
      expect(packZoneKeys).toContain(rule.zoneKey);
    }
    expect(demoPlaceRules.map((rule) => rule.zoneKey)).toEqual(
      expect.arrayContaining(['general', 'quarantine']),
    );
  });

  it('#932 TC2 the place rule keys are registered, the seeding user needs the save key, and each store role has its part', () => {
    const registered = registeredPermissions.map(permissionKey);
    expect(registered).toEqual(expect.arrayContaining([PLACE_RULE_SAVE, PLACE_RULE_VIEW]));
    expect(NEEDED_SEED_KEYS).toContain(PLACE_RULE_SAVE);
    expect(keysOf('storekeeper')).toContain(PLACE_RULE_VIEW);
    expect(keysOf('storekeeper')).not.toContain(PLACE_RULE_SAVE);
    expect(keysOf('store-in-charge')).toEqual(
      expect.arrayContaining([PLACE_RULE_SAVE, PLACE_RULE_VIEW]),
    );
    expect(keysOf('receiving-clerk')).not.toContain(PLACE_RULE_SAVE);
  });
});
