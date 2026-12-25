import type { AppDatabase } from '@loomtiq/db';
import { todayAfterDatedLot } from '../application/branch-today';

describe('the date a lot is judged on', () => {
  const tx = {} as AppDatabase;
  const branchId = 'branch-1';

  it('#1546 TC1 asks for no date when no lot has an expiry date', async () => {
    const branchToday = vi.fn().mockResolvedValue('2026-12-25');

    expect(
      await todayAfterDatedLot({ tx }, { branchToday }, { branchId, hasDatedLot: false }),
    ).toBeNull();
    expect(branchToday).not.toHaveBeenCalled();
  });

  it("#1546 TC2 gives the branch's date, read in the posting's transaction, when a lot has one", async () => {
    const branchToday = vi.fn().mockResolvedValue('2026-12-25');

    expect(await todayAfterDatedLot({ tx }, { branchToday }, { branchId, hasDatedLot: true })).toBe(
      '2026-12-25',
    );
    expect(branchToday).toHaveBeenCalledExactlyOnceWith(tx, branchId);
  });
});
