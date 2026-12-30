import { Logger } from '@nestjs/common';
import { supplierPeriodPass } from './supplier-period-providers';

describe('a pass of the supplier figures', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const passOver = (projectTenant: (tenantId: string) => Promise<unknown>) =>
    supplierPeriodPass({
      tenants: () => Promise.resolve(['tenant-a', 'tenant-b']),
      projectTenant,
    });

  it('#1805 TC2 keeps the other tenants when one fails, and names it in the log', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const projected: string[] = [];

    await passOver((tenantId) => {
      projected.push(tenantId);
      return tenantId === 'tenant-a' ? Promise.reject(new Error('no answer')) : Promise.resolve();
    }).runOnce();

    expect(projected).toEqual(['tenant-a', 'tenant-b']);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'The supplier figures of tenant tenant-a are not up to date. no answer',
    );
  });

  it('#1805 TC2 takes no further tenant after it is stopped', async () => {
    const projected: string[] = [];
    const pass = passOver((tenantId) => {
      projected.push(tenantId);
      pass.stop();
      return Promise.resolve();
    });

    await pass.runOnce();

    expect(projected).toEqual(['tenant-a']);
  });
});
