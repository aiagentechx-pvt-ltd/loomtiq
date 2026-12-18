import { initialsOf, toRecentPerson } from './floor-recent.js';

describe('recent people on a floor device', () => {
  it('IAM-D06 TC5 returns exactly the user id, the display name and the initials', () => {
    const entry = toRecentPerson({ userId: 'user-1', name: 'Asha Rao' });
    expect(Object.keys(entry).sort()).toEqual(['displayName', 'initials', 'userId']);
    expect(entry).toEqual({ userId: 'user-1', displayName: 'Asha Rao', initials: 'AR' });
  });

  it('IAM-D06 TC5 takes only the first two words and ignores extra spaces', () => {
    expect(initialsOf('  asha   kumari  rao ')).toBe('AK');
    expect(initialsOf('Asha')).toBe('A');
    expect(initialsOf('')).toBe('');
  });
});
