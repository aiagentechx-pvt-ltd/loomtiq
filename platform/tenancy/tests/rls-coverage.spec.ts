import { evaluateRlsCoverage, type TableInspection } from '../src';

function covered(overrides: Partial<TableInspection> = {}): TableInspection {
  return {
    schema: 'inventory',
    table: 'lot',
    enabled: true,
    forced: true,
    policies: [
      {
        name: 'tenant_isolation',
        permissive: true,
        command: 'ALL',
        usingExpr: "tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid",
        checkExpr: "tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid",
      },
    ],
    ...overrides,
  };
}

describe('evaluateRlsCoverage', () => {
  it('accepts a forced table whose policy names the tenant', () => {
    expect(evaluateRlsCoverage([covered()])).toEqual([]);
  });

  it('fails a table with no policy', () => {
    const failures = evaluateRlsCoverage([
      covered({ policies: [], enabled: false, forced: false }),
    ]);
    expect(failures).toEqual([
      {
        schema: 'inventory',
        table: 'lot',
        reasons: [
          'row level security is not enabled',
          'row level security is not forced',
          'no policy',
        ],
      },
    ]);
  });

  it('fails when row level security is not forced', () => {
    const failures = evaluateRlsCoverage([covered({ forced: false })]);
    expect(failures[0]?.reasons).toEqual(['row level security is not forced']);
  });

  it('fails a permissive policy that does not reference the tenant', () => {
    const failures = evaluateRlsCoverage([
      covered({
        policies: [
          {
            name: 'tenant_isolation',
            permissive: true,
            command: 'ALL',
            usingExpr: 'true',
            checkExpr: 'true',
          },
        ],
      }),
    ]);
    expect(failures[0]?.reasons).toEqual([
      'no tenant policy',
      'permissive policy tenant_isolation does not restrict reads to the tenant',
      'permissive policy tenant_isolation does not restrict writes to the tenant',
    ]);
  });

  it('fails when a wide policy is OR-ed with a tenant policy', () => {
    const good = covered().policies[0];
    if (!good) {
      throw new Error('expected a tenant policy');
    }
    const failures = evaluateRlsCoverage([
      covered({
        policies: [
          good,
          {
            name: 'open',
            permissive: true,
            command: 'ALL',
            usingExpr: 'true',
            checkExpr: 'true',
          },
        ],
      }),
    ]);
    expect(failures[0]?.reasons).toContain(
      'permissive policy open does not restrict reads to the tenant',
    );
  });
});
