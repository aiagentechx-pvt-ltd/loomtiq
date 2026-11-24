import {
  securityActivities,
  securityEventPageSchema,
  securityEventQuerySchema,
  securityEventSchema,
} from '../src';

const from = '2026-01-01T00:00:00Z';

function fieldsOf(query: Record<string, unknown>): string[] {
  const parsed = securityEventQuerySchema.safeParse(query);
  return parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0]));
}

describe('security event query', () => {
  it('has the ten required events', () => {
    expect(securityActivities).toHaveLength(10);
    expect(new Set(securityActivities).size).toBe(10);
  });

  it('defaults to page 1 and 50 rows, and reads page and pageSize from the query string', () => {
    const parsed = securityEventQuerySchema.parse({ from, to: '2026-01-02T00:00:00Z' });
    expect(parsed).toMatchObject({ page: 1, pageSize: 50 });
    expect(
      securityEventQuerySchema.parse({
        from,
        to: '2026-01-02T00:00:00Z',
        page: '3',
        pageSize: '100',
        employeeCode: ' EMP-1 ',
        activity: 'failed-login',
      }),
    ).toMatchObject({ page: 3, pageSize: 100, employeeCode: 'EMP-1', activity: 'failed-login' });
    expect(
      securityEventQuerySchema.parse({ from, to: '2026-01-02T00:00:00Z', employeeCode: '' })
        .employeeCode,
    ).toBeUndefined();
  });

  it('allows exactly 92 days and refuses one second more', () => {
    expect(fieldsOf({ from, to: '2026-04-03T00:00:00Z' })).toEqual([]);
    expect(fieldsOf({ from, to: '2026-04-03T00:00:01Z' })).toEqual(['to']);
    expect(fieldsOf({ from, to: from })).toEqual([]);
    expect(fieldsOf({ from: '2026-01-02T00:00:00Z', to: from })).toEqual(['to']);
  });

  it('refuses a page size other than 25, 50 or 100, and other bad values', () => {
    const to = '2026-01-02T00:00:00Z';
    expect(fieldsOf({ from, to, pageSize: 25 })).toEqual([]);
    for (const pageSize of [0, 10, 30, 101, 'many']) {
      expect(fieldsOf({ from, to, pageSize })).toEqual(['pageSize']);
    }
    expect(fieldsOf({ from, to, page: 0 })).toEqual(['page']);
    expect(fieldsOf({ from, to, page: 1.5 })).toEqual(['page']);
    expect(fieldsOf({ from, to, activity: 'logon' })).toEqual(['activity']);
    expect(fieldsOf({ to })).toEqual(['from']);
    expect(fieldsOf({ from, to: 'tomorrow' })).toEqual(['to']);
  });
});

describe('security event response', () => {
  const row = {
    id: '0198f000-0000-7000-8000-000000000001',
    at: '2026-01-01T00:00:00.000Z',
    employeeCode: null,
    employeeName: null,
    activity: 'failed-login',
    detail: 'Sign-in failed',
    changes: [{ label: 'Failure', before: null, after: 'Unknown code' }],
    client: { ip: '10.0.0.1', userAgent: null },
  };

  it('accepts the contract row, with a null employee for an unknown code', () => {
    expect(securityEventPageSchema.parse({ rows: [row], total: 1 }).rows[0]).toEqual(row);
  });

  it('shows each change as a label with a before and an after text', () => {
    const changes = [{ label: 'View roles', before: 'No', after: 'Yes' }];
    expect(securityEventSchema.parse({ ...row, changes }).changes).toEqual(changes);
    expect(securityEventSchema.parse({ ...row, changes: [] }).changes).toEqual([]);
    expect(
      securityEventSchema.safeParse({
        ...row,
        changes: [{ label: 'x', before: true, after: null }],
      }).success,
    ).toBe(false);
  });

  it('refuses a row outside the contract', () => {
    expect(securityEventSchema.safeParse({ ...row, activity: 'logon' }).success).toBe(false);
    expect(securityEventSchema.safeParse({ ...row, at: 'yesterday' }).success).toBe(false);
    expect(securityEventPageSchema.safeParse({ rows: [], total: -1 }).success).toBe(false);
  });
});
