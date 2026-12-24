import { PermissionCatalogue, type PermissionDefinition } from '@loomtiq/auth';
import { buildModulePorts } from '../modules/ports';
import { integrationPorts } from '../modules/integration-ports';
import { registeredPermissions } from '../permissions';
import { dailyStockCheck, integrationDispatch } from './integration-jobs';

const { inventory, purchasing } = buildModulePorts({
  db: {} as never,
  resolver: { resolve: () => Promise.reject(new Error('not used')) },
});
const integration = integrationPorts({ inventory, fileRoot: undefined });

function catalogueOf(permissions: readonly PermissionDefinition[]) {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  return catalogue;
}

const purposesOn = (catalogue: PermissionCatalogue) => [
  integrationDispatch(catalogue, { integration, purchasing }).purpose,
  dailyStockCheck(catalogue, integration).purpose,
];

describe('the jobs of the file exchange', () => {
  it('#501 TC4 each hold one key, which no person can be granted', () => {
    const catalogue = catalogueOf(registeredPermissions);
    const purposes = purposesOn(catalogue);

    expect(purposes.map(({ name, keys }) => [name, keys])).toEqual([
      ['integration dispatch', ['integration.delivery-send.save']],
      ['stock check', ['integration.stock-check.save']],
    ]);
    expect(purposes.flatMap(({ keys }) => keys).every((key) => catalogue.isInternal(key))).toBe(
      true,
    );
  });

  it('#501 TC4 stop the start when their key is one a person can be granted', () => {
    const catalogue = catalogueOf(
      registeredPermissions.map((permission) => ({ ...permission, internal: false })),
    );

    expect(() => purposesOn(catalogue)).toThrow(/may only hold internal keys/);
  });
});
