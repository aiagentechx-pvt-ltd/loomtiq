import fc from 'fast-check';
import { z } from 'zod';
import { deriveCommandId } from '../src/derive-command-id';

const sourceId = '0199b2a0-7c31-7abc-8def-000000000010';
const otherSourceId = '0199b2a0-7c31-7abc-8def-000000000011';

describe('WRT-T04 derive command id', () => {
  it('WRT-T04 TC1 gives the same id for the same source and purpose, and another id otherwise', () => {
    const derived = deriveCommandId(sourceId, 'receive-stock');
    expect(deriveCommandId(sourceId, 'receive-stock')).toBe(derived);
    expect(deriveCommandId(sourceId, 'change-status')).not.toBe(derived);
    expect(deriveCommandId(otherSourceId, 'receive-stock')).not.toBe(derived);
    expect(derived).not.toBe(sourceId);
  });

  it('WRT-T04 TC2 gives a valid UUIDv7 for fixed and random sources', () => {
    expect(z.uuidv7().safeParse(deriveCommandId(sourceId, 'receive-stock')).success).toBe(true);
    fc.assert(
      fc.property(fc.uuid(), fc.string({ minLength: 1 }), (source, purpose) => {
        fc.pre(purpose.trim().length > 0);
        return z.uuidv7().safeParse(deriveCommandId(source, purpose)).success;
      }),
      { numRuns: 200 },
    );
  });

  it('WRT-T04 TC3 throws a RangeError naming a source that is not a UUID or a blank purpose', () => {
    expect(() => deriveCommandId('not-a-uuid', 'receive-stock')).toThrow(RangeError);
    expect(() => deriveCommandId('not-a-uuid', 'receive-stock')).toThrow(/not-a-uuid/);
    expect(() => deriveCommandId(sourceId, '')).toThrow(RangeError);
    expect(() => deriveCommandId(sourceId, '  ')).toThrow(/purpose/);
  });
});
