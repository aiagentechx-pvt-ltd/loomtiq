import { eq } from 'drizzle-orm';
import { inspectionAssignmentErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { executeCommand, WriteError } from '@loomtiq/write';
import { assignInspectionRequestCommand } from '../../application/assign-request';
import { readAssignees } from '../../application/read-assignees';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { startInspectionCommand } from '../../application/start-inspection';
import type { QualityPorts } from '../../application/ports';
import { inspectionRequest } from '../../infra/schema';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  GRANTED,
  home,
  ports,
  requestBody,
} from './request-fixtures';
import { STARTER_GRANTED, startPorts } from './start-inspection-fixtures';

describe('give an inspection request to a person', () => {
  const clerk = () => home().users.corporate;
  const colleague = () => {
    const [user] = home().users.branch;
    if (!user) {
      throw new Error('the fixture needs a branch user');
    }
    return user;
  };
  const withoutRight = () => {
    const [user] = home().users.company;
    if (!user) {
      throw new Error('the fixture needs a company user');
    }
    return user;
  };
  const otherTenantPerson = () => {
    const tenant = database.fixture.tenants[1];
    if (!tenant) {
      throw new Error('the fixture needs a second tenant');
    }
    return tenant.users.corporate;
  };
  let lineNumber = 0;

  const assignPorts = {
    lookupPeople: async (
      _tx: Parameters<NonNullable<QualityPorts['lookupPeople']>>[0],
      _branchId: string,
      personIds: readonly string[],
    ) => {
      const people = new Map([
        [clerk().id, clerk().name],
        [colleague().id, colleague().name],
      ]);
      return new Map(
        personIds.flatMap((personId) => {
          const name = people.get(personId);
          return name === undefined ? [] : [[personId, name] as const];
        }),
      );
    },
  };

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    lineNumber = 0;
  });

  /** Names anyone of the tenant, as the host does, whatever they may do. */
  const namePeople: QualityPorts['namePeople'] = async (_tx, personIds) => {
    const known = [clerk(), colleague(), withoutRight()];
    return new Map(
      known.filter(({ id }) => personIds.includes(id)).map(({ id, name }) => [id, name]),
    );
  };

  function reader(user = clerk()): QualityReader {
    return {
      ports: { ...ports, namePeople },
      branchId: branchOf(home(), 0).id,
      db: database.app,
      resolver: database.resolver,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    };
  }

  async function openRequest(user = clerk()) {
    lineNumber += 1;
    const { data: created } = await create(
      user,
      requestBody({
        sourceDocument: {
          module: 'purchasing',
          type: 'goods_receipt',
          id: 'GR-ASSIGN',
          lineId: `LINE-${lineNumber}`,
        },
      }),
    );
    return created;
  }

  function assignBody(requestId: string, assigneeId: string | null, expectedVersion = 1) {
    return { commandId: uuidv7(), requestId, expectedVersion, assigneeId };
  }

  async function assign(body: unknown, user = clerk(), granted: ReadonlySet<string> = GRANTED) {
    const command = assignInspectionRequestCommand({
      branchId: branchOf(home(), 0).id,
      ports: assignPorts,
    });
    return executeCommand(await callerOf(user, granted), command, body);
  }

  async function setState(requestId: string, state: string) {
    await asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set({ state }).where(eq(inspectionRequest.id, requestId)),
    );
  }

  async function assigneeAudits(requestId: string) {
    const rows = await asUser(database, clerk(), (tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, requestId)),
    );
    return rows.filter((row) => row.fieldName === 'assignee_id');
  }

  it('#1819 TC1 assigns a request', async () => {
    const created = await openRequest();
    const { data: assigned } = await assign(assignBody(created.requestId, colleague().id));
    expect(assigned).toMatchObject({ requestId: created.requestId, version: 2, state: 'ready' });
    const { rows } = await readWorklist(reader(), {});
    const row = rows.find((found) => found.requestId === created.requestId);
    expect(row?.assignee).toEqual({ id: colleague().id, name: colleague().name });
  });

  it('#1821 TC1 names a person who may no longer take a request', async () => {
    const created = await openRequest();
    await asUser(database, clerk(), (tx) =>
      tx
        .update(inspectionRequest)
        .set({ assigneeId: withoutRight().id })
        .where(eq(inspectionRequest.id, created.requestId)),
    );
    const { rows } = await readWorklist(reader(), {});
    expect(rows[0]?.assignee).toEqual({ id: withoutRight().id, name: withoutRight().name });
  });

  it('#1821 TC1 lists the people the host names for the active branch, and nobody without a host list', async () => {
    const listAssignees = vi.fn<NonNullable<QualityPorts['listAssignees']>>();
    const { id, name } = colleague();
    listAssignees.mockResolvedValue([{ id, name }]);
    const branchReader = reader();
    const withList = { ...branchReader, ports: { ...branchReader.ports, listAssignees } };

    expect(await readAssignees(withList)).toEqual({ people: [{ id, name }] });
    expect(listAssignees.mock.calls.map(([, branchId]) => branchId)).toEqual([
      branchReader.branchId,
    ]);
    expect(await readAssignees(branchReader)).toEqual({ people: [] });
  });

  it('#1819 TC2 refuses an old version', async () => {
    const created = await openRequest();
    await assign(assignBody(created.requestId, colleague().id));
    await expect(assign(assignBody(created.requestId, clerk().id, 1))).rejects.toMatchObject({
      code: 'WRITE-003',
    });
  });

  it('#1819 TC3 refuses a closed request', async () => {
    const decided = await openRequest();
    const cancelled = await openRequest();
    await setState(decided.requestId, 'decided');
    await setState(cancelled.requestId, 'cancelled');
    for (const requestId of [decided.requestId, cancelled.requestId]) {
      const refusal: unknown = await assign(assignBody(requestId, colleague().id)).catch(
        (error: unknown) => error,
      );
      if (!(refusal instanceof WriteError)) {
        throw new Error(`expected a refusal, got ${String(refusal)}`);
      }
      expect(refusal.toBody()).toMatchObject({
        code: inspectionAssignmentErrors.requestClosed.code,
      });
    }
  });

  it('#1819 TC4 lists my work', async () => {
    const assigned = await openRequest();
    const started = await openRequest();
    const other = await openRequest(colleague());
    await assign(assignBody(assigned.requestId, clerk().id));
    await assign(assignBody(other.requestId, colleague().id));
    await executeCommand(
      await callerOf(clerk(), STARTER_GRANTED),
      startInspectionCommand({ branchId: branchOf(home(), 0).id, ports: startPorts }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-22',
        requestId: started.requestId,
        expectedRequestVersion: 1,
        standardCode: 'standard_a',
      },
    );
    const { rows } = await readWorklist(reader(), { mine: true });
    expect(rows.map((row) => row.requestId).sort()).toEqual(
      [assigned.requestId, started.requestId].sort(),
    );
  });

  it('#1819 TC5 assigns once', async () => {
    const created = await openRequest();
    const body = assignBody(created.requestId, colleague().id);
    const first = await assign(body);
    const second = await assign(body);
    expect(second.data).toEqual(first.data);
    expect(await assigneeAudits(created.requestId)).toHaveLength(1);
  });

  async function expectNotAssignable(requestId: string, assigneeId: string) {
    const refusal: unknown = await assign(assignBody(requestId, assigneeId)).catch(
      (error: unknown) => error,
    );
    if (!(refusal instanceof WriteError)) {
      throw new Error(`expected a refusal, got ${String(refusal)}`);
    }
    expect(refusal.toBody()).toMatchObject({
      code: inspectionAssignmentErrors.notAssignable.code,
    });
  }

  it('refuses a person with person_not_assignable', async () => {
    const created = await openRequest();
    await expectNotAssignable(created.requestId, uuidv7());
  });

  it('refuses a person without the right to take a request', async () => {
    const created = await openRequest();
    await expectNotAssignable(created.requestId, withoutRight().id);
  });

  it('refuses a person from the second tenant', async () => {
    const created = await openRequest();
    await expectNotAssignable(created.requestId, otherTenantPerson().id);
  });

  it('clears an assignment with null', async () => {
    const created = await openRequest();
    await assign(assignBody(created.requestId, colleague().id));
    const { data: cleared } = await assign(assignBody(created.requestId, null, 2));
    expect(cleared).toMatchObject({ requestId: created.requestId, version: 3 });
    const { rows } = await readWorklist(reader(), {});
    const row = rows.find((found) => found.requestId === created.requestId);
    expect(row?.assignee).toBeNull();
  });
});
