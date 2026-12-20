import { REPEAT_WINDOW_MS, createRepeatGuard } from '../src/scan/repeat-guard';

const CODE = 'ROLL-0001';
const START_MS = 1_000_000;

describe('repeat guard', () => {
  it('KIT-FA01 TC1 reports the same code once when it is read ten times in the window, and a different code at once', () => {
    const guard = createRepeatGuard();
    const reports = Array.from({ length: 10 }, (_, read) =>
      guard.shouldReport(CODE, START_MS + read * 100),
    );

    expect(reports.filter(Boolean)).toHaveLength(1);
    expect(guard.shouldReport('ROLL-0002', START_MS + 1000)).toBe(true);
  });

  it('KIT-FA01 TC2 reports the same code again once the window has passed', () => {
    const guard = createRepeatGuard();
    guard.shouldReport(CODE, START_MS);

    expect(guard.shouldReport(CODE, START_MS + REPEAT_WINDOW_MS - 1)).toBe(false);
    expect(guard.shouldReport(CODE, START_MS + REPEAT_WINDOW_MS)).toBe(true);
  });

  it('KIT-FA01 reports each of two alternating codes once while both are inside the window', () => {
    const guard = createRepeatGuard();
    const reports = [
      guard.shouldReport('ROLL-A', START_MS),
      guard.shouldReport('ROLL-B', START_MS + 100),
      guard.shouldReport('ROLL-A', START_MS + 200),
      guard.shouldReport('ROLL-B', START_MS + 300),
    ];

    expect(reports).toEqual([true, true, false, false]);
  });
});
