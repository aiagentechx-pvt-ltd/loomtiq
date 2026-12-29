import { buildModulePorts } from '../modules/ports';
import {
  DEFAULT_TURNAROUND_WINDOW_DAYS,
  qualityWorklistGroup,
  turnaroundWindowPort,
} from './quality-worklist';

describe('#1825 the turnaround window setting', () => {
  const window = qualityWorklistGroup.attributes['turnaround_window_days'];

  const refusalsFor = (days: number) =>
    qualityWorklistGroup.refuse?.({
      attribute: 'turnaround_window_days',
      subject: '',
      value: days,
    });

  it('#1825 TC1 has a default', () => {
    expect(window).toMatchObject({
      kind: 'integer',
      default: DEFAULT_TURNAROUND_WINDOW_DAYS,
      levels: ['tenant'],
    });
    expect(DEFAULT_TURNAROUND_WINDOW_DAYS).toBe(30);
  });

  it.each([0, 366])('#1825 TC3 refuses a window of %i days, naming the setting', (days) => {
    expect(refusalsFor(days)).toEqual([
      {
        field: 'turnaround_window_days',
        message: `The median turnaround covers 1 to 365 days, not ${String(days)}.`,
      },
    ]);
  });

  it.each([1, 365])('#1825 TC3 takes a window of %i days', (days) => {
    expect(refusalsFor(days)).toEqual([]);
  });

  it('is declared for the host and wired to quality', () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });
    expect(ports.settings.registry.find('quality_worklist')).toBe(qualityWorklistGroup);
    expect(ports.quality.turnaroundWindowDays).toEqual(expect.any(Function));
  });

  it('refuses, naming the branch, when no caller is signed in', async () => {
    const windowOf = turnaroundWindowPort(
      {
        db: {} as never,
        resolver: { resolve: () => Promise.reject(new Error('not used')) },
        settings: buildModulePorts({
          db: {} as never,
          resolver: { resolve: () => Promise.reject(new Error('not used')) },
        }).settings,
      },
      () => null,
    );
    await expect(windowOf('branch-1')).rejects.toThrow(
      'No signed-in caller to read the turnaround window of branch branch-1 as.',
    );
  });
});
