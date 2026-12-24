import { PermissionCatalogue } from '@loomtiq/auth';
import { registeredPermissions } from '../permissions';
import { outboxPruneProviders } from './outbox-prune-providers';
import { PassWorker } from './pass-worker';

vi.mock('./pass-worker', () => ({ PassWorker: vi.fn() }));

/** How often the worker runs with this setting, in milliseconds. */
function intervalWith(minutes: number | undefined): number | undefined {
  const catalogue = new PermissionCatalogue();
  catalogue.register(registeredPermissions);
  const env = {
    DATABASE_URL: 'postgresql://loomtiq:loomtiq@localhost:5432/loomtiq',
    ...(minutes === undefined ? {} : { OUTBOX_PRUNE_INTERVAL_MINUTES: minutes }),
  };
  outboxPruneProviders(env, { catalogue, tenants: () => Promise.resolve([]) });
  return vi.mocked(PassWorker).mock.lastCall?.[1].intervalMs;
}

describe('the worker of the outbox pruning', () => {
  it('#1337 TC10 never runs with an interval of 0, and every 6 hours unless set', () => {
    expect(intervalWith(0)).toBe(0);
    expect(intervalWith(60)).toBe(3_600_000);
    expect(intervalWith(undefined)).toBe(21_600_000);
  });
});
