import { describe, expect, it } from 'vitest';
import { preferenceLimits, userPreferencesSchema } from '../src/preferences';

const older = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
};

const navy = {
  name: 'Navy twill',
  filters: { search: 'twill', stateKey: 'available' },
  grouping: 'item_lot',
};

const rack = {
  name: 'Rack A1',
  filters: { locationId: '0199b2a0-7c31-7abc-8def-000000000010' },
  grouping: 'place',
};

describe('saved stock views', () => {
  it('#1836 TC1 keeps named views', () => {
    const parsed = userPreferencesSchema.parse({ ...older, savedViews: [navy, rack] });
    expect(parsed.savedViews).toEqual([navy, rack]);
  });

  it('#1836 TC2 refuses too many or repeated views', () => {
    const tooMany = Array.from({ length: preferenceLimits.savedViews + 1 }, (_, index) => ({
      name: `View ${index}`,
      filters: {},
      grouping: 'place',
    }));
    const over = userPreferencesSchema.safeParse({ ...older, savedViews: tooMany });
    expect(over.success).toBe(false);
    if (!over.success) {
      expect(over.error.issues.some((issue) => issue.message.includes('View 12'))).toBe(true);
    }

    const repeated = userPreferencesSchema.safeParse({
      ...older,
      savedViews: [navy, { ...rack, name: 'navy twill' }],
    });
    expect(repeated.success).toBe(false);
    if (!repeated.success) {
      expect(repeated.error.issues.some((issue) => issue.message.includes('navy twill'))).toBe(true);
    }
  });

  it('#1836 TC3 reads older preferences', () => {
    expect(userPreferencesSchema.parse(older).savedViews).toBeNull();
  });

  it('#1836 TC4 trims a name and refuses an unknown grouping', () => {
    const parsed = userPreferencesSchema.parse({
      ...older,
      savedViews: [{ ...navy, name: '  Navy twill  ' }],
    });
    expect(parsed.savedViews?.[0]?.name).toBe('Navy twill');
    expect(
      userPreferencesSchema.safeParse({
        ...older,
        savedViews: [{ ...navy, grouping: 'customer_order' }],
      }).success,
    ).toBe(false);
  });

  it('#1836 TC5 keeps a filtered view with no grouping', () => {
    const plain = { name: 'Navy twill', filters: { search: 'twill' }, grouping: null };
    const parsed = userPreferencesSchema.parse({ ...older, savedViews: [plain] });
    expect(parsed.savedViews).toEqual([plain]);
    expect(preferenceLimits.savedViewName).toBe(60);
  });
});
