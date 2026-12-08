import { readItemsByCodes, readPartiesByCodes } from '../index';
import { masterPartyLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';

const neverQueried: AppDatabase = Object.create(null);
const tooMany = Array.from({ length: masterPartyLimits.lookupIdsMax + 1 }, (_, i) => `C-${i}`);

describe('master-data code lookups', () => {
  it('#284 TC2 refuses more party codes than the limit, naming the field', async () => {
    await expect(readPartiesByCodes(neverQueried, tooMany)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'codes' })],
    });
  });

  it('#284 TC2 refuses more item codes than the limit, naming the field', async () => {
    await expect(readItemsByCodes(neverQueried, tooMany)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'codes' })],
    });
  });
});
