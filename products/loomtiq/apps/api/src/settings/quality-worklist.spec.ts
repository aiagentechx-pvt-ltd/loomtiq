import { checkValue } from '@loomtiq/settings';
import { buildModulePorts } from '../modules/ports';
import {
  DEFAULT_TURNAROUND_WINDOW_DAYS,
  qualityWorklistGroup,
  turnaroundWindowPort,
} from './quality-worklist';

describe('#1825 the turnaround window setting', () => {
  const window = qualityWorklistGroup.attributes['turnaround_window_days'];

  it('#1825 TC1 has a default', () => {
    expect(window).toMatchObject({
      kind: 'integer',
      default: DEFAULT_TURNAROUND_WINDOW_DAYS,
      levels: ['tenant'],
    });
    expect(DEFAULT_TURNAROUND_WINDOW_DAYS).toBe(30);
  });

  it('#1825 TC3 refuses a window out of range', () => {
    if (!window) {
      throw new Error('the turnaround window attribute is missing');
    }
    expect(checkValue(window, 0)).toBe('settings.value.range');
    expect(checkValue(window, 366)).toBe('settings.value.range');
    expect(checkValue(window, 1)).toBeNull();
    expect(checkValue(window, 365)).toBeNull();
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
