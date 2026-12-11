import { z } from 'zod';
import { deriveCommandId } from '@loomtiq/write';

describe('goods receipt derived command ids', () => {
  const confirmId = '01900000-0000-7000-8000-0000000000aa';
  const purposes = ['receive-stock', 'inspection-request:0190aaaa-0000-7000-8000-000000000001'];

  it('PUR-T04 TC10 gives ports valid UUIDv7 ids that are stable across two runs', () => {
    for (const purpose of purposes) {
      const first = deriveCommandId(confirmId, purpose);
      expect(z.uuidv7().safeParse(first).success).toBe(true);
      expect(deriveCommandId(confirmId, purpose)).toBe(first);
    }
  });

  it('PUR-T04 TC10 gives each purpose its own id', () => {
    const ids = purposes.map((purpose) => deriveCommandId(confirmId, purpose));
    expect(new Set(ids).size).toBe(purposes.length);
  });
});

describe('packing list derived command ids', () => {
  const packingListId = '01900000-0000-7000-8000-0000000000bb';

  it('#45 TC9 derives a stable submit id from the packing-list command id', () => {
    const first = deriveCommandId(packingListId, 'submit');
    expect(z.uuidv7().safeParse(first).success).toBe(true);
    expect(deriveCommandId(packingListId, 'submit')).toBe(first);
    expect(first).not.toBe(packingListId);
  });
});
