import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { locationPath, locationTypes } from '../../index';
import { findLocation, insertLocation } from '../../infra/location-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';

const database = useTestDatabase();
const home = () => homeTenant(database);
const branchId = tenantBranchId;
const branchActor = tenantBranchUser;

async function putLocation(
  user: SeededUser,
  input: {
    id?: string;
    branchId: string;
    parentId?: string | null;
    locationType?: string;
    code: string;
    name?: string;
    parentPath?: string | null;
  },
): Promise<string> {
  const id = input.id ?? uuidv7();
  const path = locationPath(input.parentPath ?? null, input.code);
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: input.branchId,
      parentId: input.parentId ?? null,
      locationType: input.locationType ?? 'storage',
      code: input.code,
      name: input.name ?? input.code,
      path,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  return id;
}

function locationSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.location',
    schema: 'inventory',
    table: 'location',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      const branch = tenant.branches[0];
      if (!branch) {
        throw new Error('tenant has no branch');
      }
      await insertLocation(tx, {
        id,
        branchId: branch.id,
        parentId: null,
        locationType: 'storage',
        code: 'ISO',
        name: 'Isolation',
        path: 'ISO',
        tenantId: tenant.id,
        actorId: tenant.users.corporate.id,
        at: new Date(),
      });
      return id;
    },
    readById: async (tx, id) => findLocation(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(location)
          .set({ name: 'Touched' })
          .where(eq(location.id, id))
          .returning({ id: location.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const branch = victim.branches[0];
      if (!branch) {
        throw new Error('victim has no branch');
      }
      await insertLocation(tx, {
        id: uuidv7(),
        branchId: branch.id,
        parentId: null,
        locationType: 'storage',
        code: 'FOR',
        name: 'Foreign',
        path: 'FOR',
        tenantId: victim.id,
        actorId: victim.users.corporate.id,
        at: new Date(),
      });
    },
  };
}

defineTenantIsolation(locationSubject());

describe('inventory location', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T11b TC2 stores a tree with locationPath and accepts every location type', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const rootId = await putLocation(user, { branchId: branch, code: 'main' });
    const rackId = await putLocation(user, {
      branchId: branch,
      parentId: rootId,
      parentPath: 'main',
      code: 'rack_a',
    });
    await putLocation(user, {
      branchId: branch,
      parentId: rackId,
      parentPath: 'main/rack_a',
      code: 'bin_01',
    });
    const root = await asUser(database, user, (tx) => findLocation(tx, rootId));
    const rack = await asUser(database, user, (tx) => findLocation(tx, rackId));
    expect(root?.path).toBe('main');
    expect(rack?.path).toBe('main/rack_a');
    for (const locationType of locationTypes) {
      if (locationType === 'storage') {
        continue;
      }
      await putLocation(user, {
        branchId: branch,
        code: `t_${locationType}`,
        locationType,
      });
    }
  });

  it('INV-T11b TC3 refuses a duplicate path in one branch and allows it in another', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    await putLocation(user, { branchId: branchId(tenant, 0), code: 'main' });
    await expectPostgres('23505', () =>
      putLocation(user, { branchId: branchId(tenant, 0), code: 'MAIN' }),
    );
    await putLocation(user, { branchId: branchId(tenant, 1), code: 'main' });
  });

  it('INV-T11b TC4 refuses a parent in another branch or a missing parent', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const root = await putLocation(user, { branchId: branchId(tenant, 0), code: 'main' });
    await expectPostgres('23503', () =>
      putLocation(user, {
        branchId: branchId(tenant, 1),
        parentId: root,
        parentPath: 'main',
        code: 'rack_a',
      }),
    );
    await expectPostgres('23503', () =>
      putLocation(user, {
        branchId: branchId(tenant, 0),
        parentId: uuidv7(),
        parentPath: 'ghost',
        code: 'rack_a',
      }),
    );
  });

  it('INV-T11b TC5 refuses a bad type, a slash in the code and a long code', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const longCode = 'x'.repeat(41);
    const badRows = [
      { locationType: 'shelf', code: 'main', path: 'main', name: 'Main' },
      { locationType: 'storage', code: 'a/b', path: 'a/b', name: 'Slash' },
      { locationType: 'storage', code: longCode, path: longCode, name: 'Long' },
    ];
    for (const row of badRows) {
      await expectPostgres('23514', () =>
        asUser(database, user, (tx) =>
          insertLocation(tx, {
            id: uuidv7(),
            branchId: branch,
            parentId: null,
            tenantId: tenant.id,
            actorId: user.id,
            at: new Date(),
            ...row,
          }),
        ),
      );
    }
  });

  it('INV-T11b TC6 enforces one virtual or in_transit location per branch', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    await putLocation(user, {
      branchId: branchId(tenant, 0),
      code: 'sup',
      locationType: 'supplier',
    });
    await expectPostgres('23505', () =>
      putLocation(user, {
        branchId: branchId(tenant, 0),
        code: 'sup2',
        locationType: 'supplier',
      }),
    );
    await putLocation(user, {
      branchId: branchId(tenant, 0),
      code: 'transit',
      locationType: 'in_transit',
    });
    await expectPostgres('23505', () =>
      putLocation(user, {
        branchId: branchId(tenant, 0),
        code: 'transit2',
        locationType: 'in_transit',
      }),
    );
    await putLocation(user, {
      branchId: branchId(tenant, 1),
      code: 'sup',
      locationType: 'supplier',
    });
    await putLocation(user, { branchId: branchId(tenant, 0), code: 'rack_a' });
    await putLocation(user, { branchId: branchId(tenant, 0), code: 'rack_b' });
  });

  it('INV-T11b TC8 keeps one branch user out of the other branch', async () => {
    const tenant = home();
    const firstUser = branchActor(tenant, 0);
    const secondUser = branchActor(tenant, 1);
    const secondBranch = branchId(tenant, 1);
    const id = await putLocation(tenant.users.corporate, {
      branchId: secondBranch,
      code: 'main',
    });
    await expectHidden(database, firstUser, (tx) => findLocation(tx, id));
    await expectCheckViolation(() =>
      putLocation(firstUser, { branchId: secondBranch, code: 'rack_a' }),
    );
    const seen = await asUser(database, tenant.users.corporate, (tx) => findLocation(tx, id));
    expect(seen?.id).toBe(id);
    const own = await putLocation(secondUser, { branchId: secondBranch, code: 'rack_b' });
    expect(await asUser(database, secondUser, (tx) => findLocation(tx, own))).not.toBeNull();
  });

  it('INV-T11b TC11 refuses deleting a parent that still has a child', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const root = await putLocation(user, { branchId: branch, code: 'main' });
    await putLocation(user, {
      branchId: branch,
      parentId: root,
      parentPath: 'main',
      code: 'rack_a',
    });
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) => tx.delete(location).where(eq(location.id, root))),
    );
  });
});
