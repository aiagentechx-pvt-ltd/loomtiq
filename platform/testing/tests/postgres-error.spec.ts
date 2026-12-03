import { expectPostgres, postgresCode } from '../src/postgres-error';

describe('postgresCode', () => {
  it('TST-T03 TC1: returns a SQLSTATE that has a letter', () => {
    expect(postgresCode({ code: '40P01' })).toBe('40P01');
    expect(postgresCode({ code: '55P03' })).toBe('55P03');
    expect(postgresCode({ code: 'P0001' })).toBe('P0001');
  });

  it('TST-T03 TC2: returns a letter SQLSTATE from a cause two levels down', () => {
    const wrapped = {
      code: 'ECONNREFUSED',
      cause: { message: 'wrapper', cause: { code: '40P01' } },
    };
    expect(postgresCode(wrapped)).toBe('40P01');
  });

  it('TST-T03 TC3: still returns digit codes and null for non-codes', () => {
    expect(postgresCode({ code: '42501' })).toBe('42501');
    expect(postgresCode({ message: 'no code' })).toBeNull();
    expect(postgresCode(null)).toBeNull();
    expect(postgresCode('plain string')).toBeNull();
    const loop: { cause?: unknown } = {};
    loop.cause = loop;
    expect(postgresCode(loop)).toBeNull();
  });
});

describe('expectPostgres', () => {
  it('TST-T03 TC4: passes when run rejects with the code on the error or cause', async () => {
    await expectPostgres('40P01', async () => {
      throw Object.assign(new Error('deadlock'), { code: '40P01' });
    });
    await expectPostgres('40P01', async () => {
      throw Object.assign(new Error('wrapped'), {
        cause: Object.assign(new Error('deadlock'), { code: '40P01' }),
      });
    });
  });

  it('TST-T03 TC5: rejects when run resolves and names the code expected', async () => {
    await expect(expectPostgres('40P01', async () => undefined)).rejects.toThrow(
      'expected SQLSTATE 40P01',
    );
  });

  it('TST-T03 TC6: rejects other or missing codes with expected, seen and cause', async () => {
    const other = Object.assign(new Error('privilege'), { code: '42501' });
    await expect(expectPostgres('40P01', async () => {
      throw other;
    })).rejects.toMatchObject({
      message: 'expected SQLSTATE 40P01, saw 42501',
      cause: other,
    });

    const bare = new Error('no sqlstate');
    await expect(expectPostgres('40P01', async () => {
      throw bare;
    })).rejects.toMatchObject({
      message: 'expected SQLSTATE 40P01, saw none',
      cause: bare,
    });
  });
});
