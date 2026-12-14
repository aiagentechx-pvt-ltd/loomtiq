import { countingResolver, fixtureScopeResolver, twoTenantFixture } from '../src';

describe('counting resolver', () => {
  it('PERF-T01 TC1 the counting resolver counts each resolve and passes the scope through', async () => {
    const graph = twoTenantFixture();
    const user = graph.tenants[0]?.users.corporate;
    if (!user) {
      throw new Error('fixture is missing a corporate user');
    }
    const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
    const inner = fixtureScopeResolver(graph);
    const counting = countingResolver(inner);
    const expected = await inner.resolve(auth);

    for (let call = 0; call < 3; call += 1) {
      await expect(counting.resolver.resolve(auth)).resolves.toEqual(expected);
    }
    expect(counting.calls()).toBe(3);

    counting.reset();
    expect(counting.calls()).toBe(0);
  });
});
