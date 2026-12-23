import {
  accessRequestListQuerySchema,
  createUserSchema,
  fulfilAccessRequestResultSchema,
  fulfilAccessRequestSchema,
  resetPasswordSchema,
  setDefaultBranchSchema,
  updateUserSchema,
  userExitSchema,
  userListCountsSchema,
  userDataSchema,
  userListQuerySchema,
  userSignInSchema,
} from '../src';

const roleId = '11111111-1111-4111-8111-111111111111';
const check = {
  checkedBy: 'Desk Dev',
  method: 'id-card-seen',
  checkedAt: new Date(Date.now() - 60_000).toISOString(),
};
const base = {
  employeeCode: 'EMP-0042',
  displayName: 'Ada',
  identityCheck: check,
  assignments: [{ level: 'corporate' as const, roleId }],
};

describe('createUserSchema', () => {
  it('takes an employee code and an identity check, and no password', () => {
    const parsed = createUserSchema.parse({ ...base, password: 'ignored-by-the-schema' });
    expect(parsed.employeeCode).toBe('EMP-0042');
    expect(parsed).not.toHaveProperty('password');
    expect(parsed.email).toBeNull();
  });

  it('keeps the email optional, and lower-cases it when present', () => {
    expect(createUserSchema.parse({ ...base, email: '' }).email).toBeNull();
    expect(createUserSchema.parse({ ...base, email: ' Ada@Example.com ' }).email).toBe(
      'ada@example.com',
    );
    expect(createUserSchema.safeParse({ ...base, email: 'not-an-email' }).success).toBe(false);
  });

  it('refuses an employee code that is empty, too long, or not a code', () => {
    for (const employeeCode of ['', '  ', 'a'.repeat(65), 'EMP 1', 'ada@example.com', '-EMP']) {
      expect(createUserSchema.safeParse({ ...base, employeeCode }).success).toBe(false);
    }
  });

  it('refuses a missing or incomplete identity check', () => {
    const { identityCheck: _omitted, ...without } = base;
    expect(createUserSchema.safeParse(without).success).toBe(false);
    for (const broken of [
      { ...check, checkedBy: ' ' },
      { ...check, method: 'telepathy' },
      { ...check, checkedAt: 'yesterday' },
      { ...check, checkedAt: new Date(Date.now() + 86_400_000).toISOString() },
    ]) {
      expect(createUserSchema.safeParse({ ...base, identityCheck: broken }).success).toBe(false);
    }
  });
});

describe('resetPasswordSchema and updateUserSchema', () => {
  it('needs the command id and the identity check for a reset', () => {
    const commandId = '01980000-0000-7000-8000-000000000001';
    expect(resetPasswordSchema.safeParse({ commandId, identityCheck: check }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ commandId }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ identityCheck: check }).success).toBe(false);
  });

  it('does not let an update change the employee code', () => {
    const parsed = updateUserSchema.parse({
      displayName: 'Ada',
      version: 1,
      employeeCode: 'EMP-9',
      assignments: [],
    });
    expect(parsed).not.toHaveProperty('employeeCode');
  });
});

describe('regional (unit) assignments', () => {
  const unitId = '22222222-2222-4222-8222-222222222222';
  const otherUnitId = '33333333-3333-4333-8333-333333333333';
  const withAssignments = (assignments: unknown[]) => ({ ...base, assignments });

  it('takes a unit and no branch or company', () => {
    expect(
      createUserSchema.safeParse(withAssignments([{ level: 'unit', roleId, unitId }])).success,
    ).toBe(true);
    expect(
      createUserSchema.safeParse(
        withAssignments([
          { level: 'unit', roleId, unitId },
          { level: 'unit', roleId, unitId: otherUnitId },
        ]),
      ).success,
    ).toBe(true);
  });

  it('refuses a unit assignment without a unit, or with a branch or company beside it', () => {
    for (const row of [
      { level: 'unit', roleId },
      { level: 'unit', roleId, unitId: null },
      { level: 'unit', roleId, unitId, branchId: unitId },
      { level: 'unit', roleId, unitId, companyId: unitId },
    ]) {
      expect(createUserSchema.safeParse(withAssignments([row])).success).toBe(false);
    }
  });

  it('refuses a unit on any other level, and the same unit twice', () => {
    for (const row of [
      { level: 'branch', roleId, branchId: otherUnitId, unitId },
      { level: 'company', roleId, companyId: otherUnitId, unitId },
      { level: 'corporate', roleId, unitId },
    ]) {
      expect(createUserSchema.safeParse(withAssignments([row])).success).toBe(false);
    }
    expect(
      createUserSchema.safeParse(
        withAssignments([
          { level: 'unit', roleId, unitId },
          { level: 'unit', roleId, unitId },
        ]),
      ).success,
    ).toBe(false);
  });

  it('applies the same rules to an update', () => {
    const update = (assignments: unknown[]) =>
      updateUserSchema.safeParse({ displayName: 'Ada', version: 1, assignments });
    expect(update([{ level: 'unit', roleId, unitId }]).success).toBe(true);
    expect(update([{ level: 'unit', roleId }]).success).toBe(false);
  });
});

describe('fulfilAccessRequestSchema', () => {
  const branchId = '22222222-2222-4222-8222-222222222222';
  const unitId = '33333333-3333-4333-8333-333333333333';
  const form = {
    userClass: 'BR' as const,
    assignments: [{ level: 'branch' as const, roleId, branchId }],
    defaultBranchId: branchId,
    email: null,
    identityCheck: check,
  };

  it('takes a class that agrees with the assignments', () => {
    expect(fulfilAccessRequestSchema.safeParse(form).success).toBe(true);
    expect(
      fulfilAccessRequestSchema.safeParse({
        ...form,
        userClass: 'CO',
        assignments: [{ level: 'corporate', roleId }],
        defaultBranchId: null,
      }).success,
    ).toBe(true);
    expect(
      fulfilAccessRequestSchema.safeParse({
        ...form,
        userClass: 'RO',
        assignments: [{ level: 'unit', roleId, unitId }],
      }).success,
    ).toBe(true);
  });

  it('refuses a class that does not match, or no assignment at all', () => {
    for (const userClass of ['CO', 'RO'] as const) {
      const result = fulfilAccessRequestSchema.safeParse({ ...form, userClass });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['assignments']);
    }
    expect(fulfilAccessRequestSchema.safeParse({ ...form, assignments: [] }).success).toBe(false);
  });

  it('needs the identity check and keeps the default branch nullable', () => {
    expect(fulfilAccessRequestSchema.safeParse({ ...form, identityCheck: undefined }).success).toBe(
      false,
    );
    expect(setDefaultBranchSchema.safeParse({ branchId: null, version: 3 }).success).toBe(true);
    expect(setDefaultBranchSchema.safeParse({ branchId: 'x', version: 3 }).success).toBe(false);
  });

  it('lists open requests unless told otherwise', () => {
    expect(accessRequestListQuerySchema.parse({}).status).toBe('open');
    expect(accessRequestListQuerySchema.parse({ status: 'all' }).status).toBe('all');
    expect(accessRequestListQuerySchema.safeParse({ status: 'done' }).success).toBe(false);
  });

  it('lets only a replay leave out the temporary password', () => {
    const data = {
      id: 'u',
      employeeCode: 'E',
      email: null,
      displayName: 'E',
      active: true,
      version: 1,
      updatedAt: '2026-11-22T00:00:00.000Z',
      assignments: [],
      userClass: 'CO',
      defaultBranchId: null,
      accessState: 'first-sign-in-pending',
      lastSignInAt: null,
      employee: null,
    };
    expect(fulfilAccessRequestResultSchema.safeParse({ data, issued: null }).success).toBe(true);
    expect(
      fulfilAccessRequestResultSchema.safeParse({
        data,
        issued: { temporaryPassword: 'x', expiresAt: '2026-12-01T00:00:00.000Z' },
      }).success,
    ).toBe(true);
    expect(fulfilAccessRequestResultSchema.safeParse({ data }).success).toBe(false);
  });
});

describe('Users redesign', () => {
  const branchA = '22222222-2222-4222-8222-222222222222';
  const branchB = '33333333-3333-4333-8333-333333333333';
  const branchRows = [
    { level: 'branch' as const, roleId, branchId: branchA },
    { level: 'branch' as const, roleId, branchId: branchB },
  ];

  it('reads the list view, class, branch and role filters from a query string', () => {
    const parsed = userListQuerySchema.parse({
      view: 'wrong-passwords',
      userClass: 'CO, BR',
      branchId: branchA,
      roleId,
      sortField: 'lastSignInAt',
    });
    expect(parsed.view).toBe('wrong-passwords');
    expect(parsed.userClass).toEqual(['CO', 'BR']);
    expect(parsed.branchId).toBe(branchA);
    expect(parsed.status).toBe('active');
  });

  it('treats empty filters as absent, and refuses unknown ones', () => {
    const parsed = userListQuerySchema.parse({ view: '', userClass: '', branchId: '', roleId: '' });
    expect(parsed.view).toBeUndefined();
    expect(parsed.userClass).toEqual([]);
    expect(parsed.branchId).toBeUndefined();
    expect(userListQuerySchema.safeParse({ view: 'locked' }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ userClass: 'XX' }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ branchId: 'not-a-uuid' }).success).toBe(false);
  });

  it('needs a count for every view', () => {
    const counts = {
      all: 312,
      active: 309,
      'wrong-passwords': 1,
      'first-sign-in-pending': 1,
      'blocked-workforce-exit': 1,
      inactive: 1,
    };
    expect(userListCountsSchema.parse(counts)).toEqual(counts);
    expect(userListCountsSchema.safeParse({ ...counts, inactive: undefined }).success).toBe(false);
  });

  it('saves class and default branch with the assignments, and checks the class', () => {
    const body = { displayName: 'Ada', version: 3, assignments: branchRows };
    expect(updateUserSchema.parse(body).userClass).toBeUndefined();
    expect(
      updateUserSchema.parse({ ...body, userClass: 'BR', defaultBranchId: branchA })
        .defaultBranchId,
    ).toBe(branchA);
    expect(updateUserSchema.parse({ ...body, defaultBranchId: null }).defaultBranchId).toBeNull();
    const wrongClass = updateUserSchema.safeParse({ ...body, userClass: 'CO' });
    expect(wrongClass.success).toBe(false);
    expect(wrongClass.error?.issues[0]?.path).toEqual(['assignments']);
  });

  it('describes the sign-in panel and the exit page', () => {
    expect(
      userSignInSchema.safeParse({
        passwordChangedAt: null,
        recentWrongPasswords: 0,
        wrongPasswordLimit: 5,
        lastSignInAt: null,
        sessions: [
          {
            since: '2026-11-18T03:25:00.000Z',
            lastActivityAt: '2026-11-18T04:00:00.000Z',
            channel: 'web',
            userAgent: null,
            locked: false,
          },
        ],
        singleSessionPerChannel: true,
      }).success,
    ).toBe(true);
    const exit = {
      blockedAt: '2026-11-15T08:50:00.000Z',
      approvedBy: 'Neha Kapoor',
      lastWorkingDay: '2026-11-15',
      sessionsEnded: 1,
      events: [{ at: '2026-11-15T08:50:00.000Z', activity: 'exit-restriction', detail: 'x' }],
    };
    expect(userExitSchema.safeParse(exit).success).toBe(true);
    expect(
      userExitSchema.safeParse({ ...exit, blockedAt: null, sessionsEnded: null }).success,
    ).toBe(true);
    expect(userExitSchema.safeParse({ ...exit, lastWorkingDay: '15/11/2026' }).success).toBe(false);
    expect(
      userExitSchema.safeParse({ ...exit, events: [{ ...exit.events[0], activity: 'locked' }] })
        .success,
    ).toBe(false);
  });
});

describe('#660 user data kind', () => {
  const userData = {
    id: roleId,
    employeeCode: 'EMP-0042',
    email: null,
    displayName: 'Ada',
    active: true,
    version: 1,
    updatedAt: '2026-12-18T09:00:00.000Z',
    assignments: [],
    userClass: 'CO',
    defaultBranchId: null,
    accessState: 'active',
    lastSignInAt: null,
    employee: null,
  };

  it('#660 TC1 accepts a staff user, a supplier user and a user with no kind', () => {
    expect(userDataSchema.safeParse({ ...userData, userKind: 'staff' }).success).toBe(true);
    expect(userDataSchema.safeParse({ ...userData, userKind: 'supplier' }).success).toBe(true);
    expect(userDataSchema.safeParse(userData).success).toBe(true);
  });

  it('#660 TC1 refuses a kind that is neither staff nor supplier', () => {
    expect(userDataSchema.safeParse({ ...userData, userKind: 'contractor' }).success).toBe(false);
  });
});
