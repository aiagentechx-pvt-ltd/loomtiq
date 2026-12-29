import 'reflect-metadata';
import type { InspectionAssignees } from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { hostUsers } from './host-support';
import { useInspectionHost } from './inspection-host-support';

const database = useTestDatabase();
const ASSIGNEES_PATH = '/v1/quality/assignees';
const MAY_INSPECT = ['quality.request.view', 'quality.inspection.save'];

describe('#1821 the people a request can be given to', () => {
  const host = useInspectionHost(database);

  function otherBranchThan(branchId: string): string {
    const other = database.fixture.tenants[0]?.branches.find(({ id }) => id !== branchId);
    if (!other) {
      throw new Error('The fixture needs a second branch.');
    }
    return other.id;
  }

  it('#1821 TC1 lists only the people who may inspect at the branch', async () => {
    const shift = await host.startShift();
    const { makeUser } = hostUsers(database, host.issuer);
    const here = await makeUser('INSPECTS-HERE', MAY_INSPECT, shift.branchId);
    const everywhere = await makeUser('INSPECTS-ALL', MAY_INSPECT);
    const elsewhere = await makeUser('ELSEWHERE', MAY_INSPECT, otherBranchThan(shift.branchId));
    const viewer = await makeUser('ONLY-VIEWS', ['quality.request.view'], shift.branchId);

    const { people } = await host.step<InspectionAssignees>(shift, {
      method: 'GET',
      path: ASSIGNEES_PATH,
      bearer: shift.owner,
    });

    expect(people).toEqual(
      expect.arrayContaining([
        { id: here.id, name: 'Name of INSPECTS-HERE' },
        { id: everywhere.id, name: 'Name of INSPECTS-ALL' },
      ]),
    );
    const listed = people.map(({ id }) => id);
    expect(listed).not.toContain(elsewhere.id);
    expect(listed).not.toContain(viewer.id);
  });

  it('#1821 TC1 refuses the list to a person who may not assign requests', async () => {
    const shift = await host.startShift();
    const inspector = await hostUsers(database, host.issuer).makeUser(
      'ONLY-INSPECTS',
      MAY_INSPECT,
      shift.branchId,
    );

    const { status } = await host.attempt(shift, {
      method: 'GET',
      path: ASSIGNEES_PATH,
      bearer: await inspector.token(),
    });

    expect(status).toBe(403);
  });
});
