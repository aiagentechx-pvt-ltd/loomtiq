import type { InventoryDeps } from '../api/deps';
import { writePorts } from '../api/write-session';

type WritePortName = keyof ReturnType<typeof writePorts>;

describe('the ports a command gets from its route', () => {
  it('#968 TC1 passes on the tenant unit decimals, so a typed quantity is judged on every route', async () => {
    const decimals = new Map([['PCS', 0]]);
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      unitDecimals: () => Promise.resolve(decimals),
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
    };

    expect(writePorts({ ports }).unitDecimals).toBe(ports.unitDecimals);
  });

  it('#931 TC5 passes on the pack zones, so a put-away is checked against them on every route', () => {
    const placeZones = () => ({ zones: [] });
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
      placeZones,
    };

    expect(writePorts({ ports }).placeZones).toBe(placeZones);
  });

  it('#990 passes on the release check, so a hand release out of quality hold is judged on every route', () => {
    const confirmRelease = () => Promise.resolve([]);
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
      confirmRelease,
    };

    expect(writePorts({ ports }).confirmRelease).toBe(confirmRelease);
  });
});
