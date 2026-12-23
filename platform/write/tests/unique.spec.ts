import { isUniqueViolation, isUniqueViolationOn, refuseUniqueViolation } from '../src/unique';

const namedUnique = { code: '23505', constraint: 'x_uidx' };

describe('WRT-T05 unique violation on a named constraint', () => {
  it('WRT-T05 TC1 is true for a unique violation on the named constraint, plain or nested', () => {
    expect(isUniqueViolationOn(namedUnique, 'x_uidx')).toBe(true);

    const nested = new Error('outer', {
      cause: new Error('middle', { cause: namedUnique }),
    });
    expect(isUniqueViolationOn(nested, 'x_uidx')).toBe(true);
  });

  it('WRT-T05 TC2 is false for anything that is not that unique violation', () => {
    expect(
      isUniqueViolationOn(
        { code: '23505', constraint: 'other_uidx' },
        'x_uidx',
      ),
    ).toBe(false);
    expect(
      isUniqueViolationOn(
        { code: '23503', constraint: 'x_uidx' },
        'x_uidx',
      ),
    ).toBe(false);
    expect(isUniqueViolationOn({ code: '23505' }, 'x_uidx')).toBe(false);
    expect(
      isUniqueViolationOn(
        { code: '23505', message: 'duplicate key value violates unique constraint "x_uidx"' },
        'x_uidx',
      ),
    ).toBe(false);
    expect(isUniqueViolationOn(null, 'x_uidx')).toBe(false);
    expect(isUniqueViolationOn('x_uidx', 'x_uidx')).toBe(false);
  });

  it('WRT-T05 TC3 keeps isUniqueViolation true for wrapped 23505 and false for 23503', () => {
    const wrappedUnique = new Error('drizzle', { cause: { code: '23505' } });
    expect(isUniqueViolation(wrappedUnique)).toBe(true);

    const wrappedForeignKey = new Error('drizzle', {
      cause: { code: '23503' },
    });
    expect(isUniqueViolation(wrappedForeignKey)).toBe(false);
  });
});

describe('refusing a unique violation on a named constraint', () => {
  const refuse = (): never => {
    throw new Error('the number is taken');
  };

  it('#370 TC3 refuses a violation of that constraint', async () => {
    const write = Promise.reject(new Error('insert failed', { cause: namedUnique }));
    await expect(refuseUniqueViolation(write, { constraint: 'x_uidx', refuse })).rejects.toThrow(
      'the number is taken',
    );
  });

  it('#370 TC3 passes on what the write returns, and any other error', async () => {
    const stored = refuseUniqueViolation(Promise.resolve('ok'), { constraint: 'x_uidx', refuse });
    await expect(stored).resolves.toBe('ok');

    const otherIndex = new Error('insert failed', { cause: namedUnique });
    const write = Promise.reject(otherIndex);
    await expect(refuseUniqueViolation(write, { constraint: 'y_uidx', refuse })).rejects.toBe(
      otherIndex,
    );
  });
});
