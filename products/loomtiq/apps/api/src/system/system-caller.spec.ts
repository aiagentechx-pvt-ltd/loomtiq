import { PermissionCatalogue } from '@loomtiq/auth';
import { systemContext, systemPurpose, type SystemEnv } from './system-caller';

const catalogue = new PermissionCatalogue();
catalogue.register([
  { module: 'demo', menu: 'screen', action: 'view', label: 'View' },
  { module: 'demo', menu: 'job', action: 'edit', label: 'Run the job', internal: true },
]);
const env: SystemEnv = {
  db: {} as SystemEnv['db'],
  catalogue,
  resolver: { resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }) },
};
const tenantId = '019e0000-0000-7000-8000-000000000a01';
const purposeId = '019e0000-0000-7000-8000-0000000000f1';

describe('system caller', () => {
  it('acts as the system with corporate scope and only the purpose keys', () => {
    const purpose = systemPurpose(catalogue, {
      id: purposeId,
      name: 'demo job',
      keys: ['demo.job.edit'],
    });
    const context = systemContext(env, purpose, tenantId);
    expect(context.actor).toEqual({ type: 'system', id: purposeId, label: 'system: demo job' });
    expect(context.auth).toEqual({
      tenantId,
      userId: purposeId,
      assignment: { level: 'corporate' },
    });
    expect([...context.granted]).toEqual(['demo.job.edit']);
  });

  it('refuses a key a person can be granted', () => {
    expect(() =>
      systemPurpose(catalogue, { id: purposeId, name: 'bad', keys: ['demo.screen.view'] }),
    ).toThrow(/only hold internal keys/);
  });

  it('refuses an unknown key and a purpose id that is not a UUID', () => {
    expect(() =>
      systemPurpose(catalogue, { id: purposeId, name: 'bad', keys: ['demo.nothing.edit'] }),
    ).toThrow(/unknown key/);
    expect(() => systemPurpose(catalogue, { id: 'x', name: 'bad', keys: [] })).toThrow(/UUID/);
  });

  it('refuses a tenant id that is not a UUID', () => {
    const purpose = systemPurpose(catalogue, { id: purposeId, name: 'demo job', keys: [] });
    expect(() => systemContext(env, purpose, 'not-a-uuid')).toThrow();
  });
});
