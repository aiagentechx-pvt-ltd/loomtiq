import {
  applicationListSchema,
  applications,
  flattenPolicyPatch,
  policyQuerySchema,
  policyViewSchema,
  updatePolicySchema,
} from '../src';

function issuesOf(body: unknown): { path: string; message: string }[] {
  const parsed = updatePolicySchema.safeParse(body);
  if (parsed.success) {
    return [];
  }
  return parsed.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

describe('updatePolicySchema', () => {
  it('takes nested values, null to remove, and a version', () => {
    const parsed = updatePolicySchema.parse({
      application: 'web',
      values: { idleMinutes: 10, password: { minLength: 12, upper: true }, warnSeconds: null },
      version: 0,
    });
    expect(flattenPolicyPatch(parsed.values)).toEqual({
      idleMinutes: 10,
      'password.minLength': 12,
      'password.upper': true,
      warnSeconds: null,
    });
  });

  it('takes null for the customer level', () => {
    expect(
      updatePolicySchema.safeParse({
        application: null,
        values: { mfa: { requiredForPrivileged: true } },
        version: 3,
      }).success,
    ).toBe(true);
  });

  it('names one issue for each value out of range, with the ranges of the contract', () => {
    const issues = issuesOf({
      application: null,
      values: {
        idleMinutes: 481,
        absoluteHours: 0,
        warnSeconds: 14,
        password: { minLength: 7 },
      },
      version: 1,
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      'values.idleMinutes',
      'values.absoluteHours',
      'values.warnSeconds',
      'values.password.minLength',
    ]);
    expect(issues[0]?.message).toBe('Enter a whole number from 1 to 480.');
  });

  it('allows the ends of each range', () => {
    expect(
      issuesOf({
        application: null,
        values: {
          idleMinutes: 480,
          absoluteHours: 1,
          warnSeconds: 300,
          password: { minLength: 64 },
        },
        version: 1,
      }),
    ).toEqual([]);
  });

  it('gives one issue for a fraction or a string, not two', () => {
    expect(issuesOf({ application: null, values: { idleMinutes: 5.5 }, version: 1 })).toHaveLength(
      1,
    );
    expect(issuesOf({ application: null, values: { idleMinutes: '5' }, version: 1 })).toHaveLength(
      1,
    );
  });

  it('refuses an unknown value, an unknown application, an empty change and a bad version', () => {
    expect(
      issuesOf({ application: null, values: { theme: 'dark', idleMinutes: 5 }, version: 1 }),
    ).toHaveLength(1);
    expect(issuesOf({ application: 'kiosk', values: { idleMinutes: 5 }, version: 1 })).toHaveLength(
      1,
    );
    expect(issuesOf({ application: null, values: {}, version: 1 })).toEqual([
      { path: 'values', message: 'Change at least one value.' },
    ]);
    expect(issuesOf({ application: null, values: { idleMinutes: 5 }, version: -1 })).toHaveLength(
      1,
    );
    expect(issuesOf({ values: { idleMinutes: 5 }, version: 1 })).toHaveLength(1);
  });

  it('refuses a flag that is not true or false', () => {
    expect(
      issuesOf({ application: null, values: { keepSignedInAllowed: 'yes' }, version: 1 }),
    ).toHaveLength(1);
  });
});

describe('policy view and applications', () => {
  it('describes a view with the source of each value', () => {
    expect(
      policyViewSchema.safeParse({
        application: null,
        version: 0,
        values: { idleMinutes: { value: 5, source: 'default' } },
      }).success,
    ).toBe(true);
  });

  it('lists web and mobile', () => {
    expect(applicationListSchema.parse(applications).map((application) => application.id)).toEqual([
      'web',
      'mobile',
    ]);
  });

  it('reads an optional application query', () => {
    expect(policyQuerySchema.safeParse({}).success).toBe(true);
    expect(policyQuerySchema.safeParse({ application: 'mobile' }).success).toBe(true);
    expect(policyQuerySchema.safeParse({ application: 'x' }).success).toBe(false);
  });
});

describe('#613 floor sign-in policy values', () => {
  it('#613 TC5 refuses a floor value the contract does not know', () => {
    expect(
      issuesOf({ application: null, values: { floor: { recentFoo: 2 } }, version: 0 }).length,
    ).toBeGreaterThan(0);
  });

  it('#613 TC2 refuses a PIN length of 3 or 7 and accepts 4 and 6', () => {
    for (const length of [3, 7]) {
      expect(issuesOf({ application: null, values: { pin: { length } }, version: 0 })).toHaveLength(
        1,
      );
    }
    for (const length of [4, 6]) {
      expect(issuesOf({ application: null, values: { pin: { length } }, version: 0 })).toEqual([]);
    }
  });
});
