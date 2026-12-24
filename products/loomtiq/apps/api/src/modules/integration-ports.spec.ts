import { readOutboxEvents, readOutboxEventsByIds } from '@loomtiq/inventory';
import { findBranchCodes } from '@loomtiq/org';
import { readUnitsByCodes } from '@loomtiq/reference';
import { integrationPorts } from './integration-ports';
import { buildModulePorts } from './ports';

const { inventory } = buildModulePorts({
  db: {} as never,
  resolver: { resolve: () => Promise.reject(new Error('not used')) },
});

describe('the ports of the file exchange', () => {
  it('#501 TC1 read stock events, units and branch codes from the modules that own them', () => {
    const ports = integrationPorts({ inventory, fileRoot: undefined });

    expect(ports.outboxEvents).toBe(readOutboxEvents);
    expect(ports.outboxEventsById).toBe(readOutboxEventsByIds);
    expect(ports.loomtiqUnits).toBe(readUnitsByCodes);
    expect(ports.branchCodes).toBe(findBranchCodes);
  });

  it('#501 TC1 #501 TC6 install the file adapter only when the deployment names a root', () => {
    const adapterKeys = (fileRoot?: string) =>
      integrationPorts({ inventory, fileRoot }).adapters.map(({ key }) => key);

    expect(adapterKeys('/srv/files')).toEqual(['file']);
    expect(adapterKeys()).toEqual([]);
  });
});
