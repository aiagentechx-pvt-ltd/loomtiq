import { homePreferencesSchema, updatePreferencesSchema, userPreferencesSchema } from '../src';

const home = { widgets: [{ id: 'working-context', span: 12 }], suggestions: 'shown', dismissed: [] };
const prefs = {
  startOn: null,
  home,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
  savedViews: null,
};

describe('preferences contracts', () => {
  it('reads the whole object, every key nullable', () => {
    expect(userPreferencesSchema.parse(prefs)).toEqual(prefs);
    expect(userPreferencesSchema.parse({ ...prefs, home: null }).home).toBeNull();
  });
  it('accepts only the contract spans', () => {
    for (const span of [3, 4, 5, 6, 7, 8, 12]) {
      expect(homePreferencesSchema.safeParse({ ...home, widgets: [{ id: 'a', span }] }).success).toBe(true);
    }
    for (const span of [1, 2, 9, 10, 11, 13]) {
      expect(homePreferencesSchema.safeParse({ ...home, widgets: [{ id: 'a', span }] }).success).toBe(false);
    }
  });
  it('refuses more than 24 widgets and more than 50 dismissed', () => {
    const widgets = Array.from({ length: 25 }, (_, i) => ({ id: `w${i}`, span: 3 }));
    expect(homePreferencesSchema.safeParse({ ...home, widgets }).success).toBe(false);
    expect(homePreferencesSchema.safeParse({ ...home, widgets: widgets.slice(0, 24) }).success).toBe(true);
    const dismissed = Array.from({ length: 51 }, (_, i) => `w${i}`);
    expect(homePreferencesSchema.safeParse({ ...home, dismissed }).success).toBe(false);
  });
  it('refuses a suggestions value outside shown and hidden', () => {
    expect(homePreferencesSchema.safeParse({ ...home, suggestions: 'off' }).success).toBe(false);
  });
  it('takes a partial update, with null as a reset, and refuses an unknown key', () => {
    expect(updatePreferencesSchema.parse({ home: null })).toEqual({ home: null });
    expect(updatePreferencesSchema.parse({})).toEqual({});
    expect(updatePreferencesSchema.safeParse({ colour: 'red' }).success).toBe(false);
    expect(updatePreferencesSchema.parse({ savedViews: null })).toEqual({ savedViews: null });
  });
});
