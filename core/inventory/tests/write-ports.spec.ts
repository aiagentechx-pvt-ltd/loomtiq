import type { InventoryDeps } from '../api/deps';
import type { InventoryPorts } from '../application/ports';
import { readPortsOf } from '../api/read-session';
import { writePorts } from '../api/write-session';

type WritePortName = keyof ReturnType<typeof writePorts>;

const entryDecimals = () => Promise.resolve(new Map());
const branchToday = () => Promise.resolve('2026-12-25');

describe('the ports a command gets from its route', () => {
  it('#968 TC1 passes on the entry decimals, so a typed quantity is judged on every route', () => {
    const ports: Pick<InventoryDeps['ports'], WritePortName> = {
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      branchToday,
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
      branchToday,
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
      branchToday,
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
      branchToday,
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
      branchToday,
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
    };

    expect(writePorts({ ports })).not.toHaveProperty('requestIssued');
  });

  it('#1546 TC4 passes on the date and the shelf-life rules, so life is judged on every route', () => {
    const shelfLifeRules = () =>
      Promise.resolve({ receiptShortLife: 'refuse' as const, dispatchMinimumLife: null });
    const ports: InventoryDeps['ports'] = {
      personNames: () => Promise.resolve(new Map()),
      unitCodes: () => Promise.resolve(new Map()),
      entryDecimals,
      companyOfBranch: () => Promise.resolve('company-1'),
      branchToday,
      trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
      stockStates: () => ({ labels: [], rules: [] }),
      shelfLifeRules,
    };

    expect(writePorts({ ports })).toMatchObject({ branchToday, shelfLifeRules });
    expect(readPortsOf({ ports })).toMatchObject({ shelfLifeRules });
  });

  it('#1546 TC5 needs a host that gives the branch date', () => {
    // @ts-expect-error a host without the date must not compile: expiry would go unchecked
    const withoutDate: Pick<InventoryPorts, 'branchToday'> = {};

    expect(withoutDate).toEqual({});
  });
});
