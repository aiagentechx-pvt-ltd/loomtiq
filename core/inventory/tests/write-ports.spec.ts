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
});
