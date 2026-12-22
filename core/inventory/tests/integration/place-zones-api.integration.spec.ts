import { placeZoneListSchema } from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { ports, useFixtureDatabase } from './inventory-fixtures';
import { inventoryHttpController } from './inventory-http-fixture';
import { stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const zones = [
  { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
];

describe('place zones route', () => {
  it('#936 TC1 gives each zone with its word and statuses', () => {
    const routes = inventoryHttpController(database, {
      ports: {
        ...ports,
        ...stockReadPorts(),
        placeZones: () => ({ zones }),
        placeZoneLabels: () => ({ general: 'General stock' }),
      },
    });

    const answer = routes.placeZones();

    expect(placeZoneListSchema.parse(answer.data)).toEqual({
      zones: [{ key: 'general', label: 'General stock', statuses: ['available'] }],
    });
  });

  it('#936 TC1 gives an empty list when the host loads no zones', () => {
    const routes = inventoryHttpController(database, {
      ports: { ...ports, ...stockReadPorts() },
    });

    expect(routes.placeZones().data).toEqual({
      zones: [],
    });
  });
});
