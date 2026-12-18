import { cachedTenantList, TENANT_LIST_REFRESH_MS } from './cached-tenants';

describe('cachedTenantList', () => {
  it('PERF-T13 TC1 the workers read the tenant list once per refresh', async () => {
    let now = 0;
    const read = vi.fn(() => Promise.resolve(['tenant_a', 'tenant_b']));
    const tenants = cachedTenantList(read, TENANT_LIST_REFRESH_MS, () => now);
    for (let pass = 0; pass < 30; pass += 1) {
      now = pass * 9_000;
      expect(await tenants()).toEqual(['tenant_a', 'tenant_b']);
    }
    expect(read).toHaveBeenCalledTimes(1);
    now = TENANT_LIST_REFRESH_MS;
    await tenants();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('PERF-T13 TC1 a clock stepped back makes the next pass read again', async () => {
    let now = 10_000;
    const read = vi.fn(() => Promise.resolve(['tenant_a']));
    const tenants = cachedTenantList(read, TENANT_LIST_REFRESH_MS, () => now);
    await tenants();
    now = 5_000;
    await tenants();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('PERF-T13 TC2 a failed read is not kept and the next pass reads again', async () => {
    const read = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new Error('IAM is down'))
      .mockResolvedValue(['a']);
    const tenants = cachedTenantList(read, TENANT_LIST_REFRESH_MS, () => 0);
    await expect(tenants()).rejects.toThrow('IAM is down');
    expect(await tenants()).toEqual(['a']);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
