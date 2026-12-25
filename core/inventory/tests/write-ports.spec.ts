import type { InventoryDeps } from '../api/deps';
import { writePorts } from '../api/write-session';

type WritePortName = keyof ReturnType<typeof writePorts>;

const entryDecimals = () => Promise.resolve(new Map());

describe('the ports a command gets from its route', () => {
  it('#968 TC1 passes on the entry decimals, so a typed quantity is judged on every route', () => {
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
    };

    expect(writePorts({ ports }).entryDecimals).toBe(entryDecimals);
  });

  it('#931 TC5 passes on the pack zones, so a put-away is checked against them on every route', () => {
    const placeZones = () => ({ zones: [] });
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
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
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
      confirmRelease,
    };

    expect(writePorts({ ports }).confirmRelease).toBe(confirmRelease);
  });

  it('#1477 TC6 passes on the request issued port, so the owner of a request hears of an issue on every route', () => {
    const requestIssued = () => Promise.resolve();
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
      requestIssued,
    };

    expect(writePorts({ ports }).requestIssued).toBe(requestIssued);
  });

  it('#1477 TC4 leaves the request issued port out when the host wires none', () => {
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
    };

    expect(writePorts({ ports })).not.toHaveProperty('requestIssued');
  });
});
