import { uuidv7 } from '../src/uuidv7';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('uuidv7', () => {
  it('sets the version and variant bits', () => {
    expect(uuidv7(1_700_000_000_000)).toMatch(UUID_V7);
  });

  it('sorts by timestamp', () => {
    const earlier = uuidv7(1_700_000_000_000);
    const later = uuidv7(1_700_000_000_050);
    expect(earlier < later).toBe(true);
  });

  it('advances within the same millisecond', () => {
    const first = uuidv7(1_700_000_000_000);
    const second = uuidv7(1_700_000_000_000);
    expect(first).not.toBe(second);
    expect(first < second).toBe(true);
  });

  it('rejects a timestamp that does not fit in 48 bits', () => {
    expect(() => uuidv7(-1)).toThrow(/timestamp/);
    expect(() => uuidv7(0x1_0000_0000_0000)).toThrow(/timestamp/);
  });
});
