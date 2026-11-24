import { claimEmploymentEvents, employeeAccessState, setEmployeeStatus } from '../../application';
import { database, deps, hire, home, scoped, seedOrg, where } from './support';

describe('session check state and outbox claim', () => {
  beforeEach(seedOrg);

  async function leave(code: string): Promise<string> {
    const created = await hire({ code });
    await setEmployeeStatus(deps(where().head), created.code, {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: created.version,
    });
    return created.id;
  }

  it('tells active, inactive, unknown and no-master apart, ignoring case', async () => {
    const head = where().head;
    expect(await scoped(head, (tx) => employeeAccessState(tx, 'A1'))).toBe('no-master');
    await hire({ code: 'A1' });
    expect(await scoped(head, (tx) => employeeAccessState(tx, 'a1'))).toBe('active');
    expect(await scoped(head, (tx) => employeeAccessState(tx, 'B2'))).toBe('unknown');
    await leave('C3');
    expect(await scoped(head, (tx) => employeeAccessState(tx, 'c3'))).toBe('inactive');
  });

  it('does not see another tenant employees', async () => {
    await hire({ code: 'A1' });
    const other = database.fixture.tenants[1]?.users.corporate;
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }
    expect(await scoped(other, (tx) => employeeAccessState(tx, 'A1'))).toBe('no-master');
    expect(home().id).not.toBe(other.tenantId);
  });

  it('skips events another consumer holds and the ids it is told to exclude', async () => {
    const a1 = await leave('A1');
    const b2 = await leave('B2');
    const head = where().head;
    await scoped(head, async (first) => {
      const [one] = await claimEmploymentEvents(first, { limit: 1 });
      expect(one?.employeeId).toBe(a1);
      const second = await scoped(head, (tx) => claimEmploymentEvents(tx, { limit: 5 }));
      expect(second.map((event) => event.employeeId)).toEqual([b2]);
      const skipped = await scoped(head, (tx) =>
        claimEmploymentEvents(tx, { limit: 5, excludeIds: second.map((event) => event.id) }),
      );
      expect(skipped).toEqual([]);
    });
  });
});
