import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { chromeColourIds } from '../../theme/palette';
import { activePreset, defaultLayout, layoutPresets, layoutSchema, mergeLayout } from './config';

function presetPatch(key: string) {
  const preset = layoutPresets.find((entry) => entry.key === key);
  if (!preset) {
    throw new Error(`no preset ${key}`);
  }
  return preset.patch;
}

describe('layout config', () => {
  it('deep-merges the aside', () => {
    expect(mergeLayout(defaultLayout, { aside: { open: true } }).aside).toEqual({
      mode: 'push',
      width: 360,
      open: true,
    });
  });

  it('clamps widths', () => {
    expect(mergeLayout(defaultLayout, { siderWidth: 9999 }).siderWidth).toBe(400);
    expect(mergeLayout(defaultLayout, { siderWidth: 10 }).siderWidth).toBe(184);
    expect(mergeLayout(defaultLayout, { aside: { width: 9999 } }).aside.width).toBe(640);
    expect(mergeLayout(defaultLayout, { aside: { width: 10 } }).aside.width).toBe(280);
  });

  it('ignores undefined patch fields', () => {
    const merged = mergeLayout(defaultLayout, {
      rail: undefined,
      siderWidth: undefined,
      aside: { open: undefined, width: undefined },
    });
    expect(merged).toEqual(defaultLayout);
  });

  it('ignores non-finite widths', () => {
    expect(mergeLayout(defaultLayout, { siderWidth: Number.NaN }).siderWidth).toBe(240);
    expect(
      mergeLayout(defaultLayout, { aside: { width: Number.POSITIVE_INFINITY } }).aside.width,
    ).toBe(360);
  });

  it('rejects values outside the model', () => {
    expect(layoutSchema.safeParse(defaultLayout).success).toBe(true);
    expect(layoutSchema.safeParse({ ...defaultLayout, rail: 'wide' }).success).toBe(false);
    expect(layoutSchema.safeParse({ ...defaultLayout, siderWidth: 9999 }).success).toBe(false);
    expect(
      layoutSchema.safeParse({ ...defaultLayout, aside: { ...defaultLayout.aside, width: 10 } })
        .success,
    ).toBe(false);
  });

  it('keeps the compact default', () => {
    expect(defaultLayout.density).toBe('compact');
  });

  it('defaults the fly pin to off and accepts only booleans', () => {
    expect(defaultLayout.navPinned).toBe(false);
    expect(layoutSchema.safeParse({ ...defaultLayout, navPinned: true }).success).toBe(true);
    expect(layoutSchema.safeParse({ ...defaultLayout, navPinned: 'yes' }).success).toBe(false);
    expect(mergeLayout(defaultLayout, { navPinned: true }).navPinned).toBe(true);
  });

  it('defines the five presets, valid and named in the catalogue', () => {
    expect(layoutPresets.map((preset) => preset.key)).toEqual([
      'default',
      'classic',
      'compact',
      'light',
      'focus',
    ]);
    for (const preset of layoutPresets) {
      expect(layoutSchema.safeParse(mergeLayout(defaultLayout, preset.patch)).success).toBe(true);
      expect(en[preset.nameKey]).toBeTruthy();
    }
    expect(layoutPresets.map((preset) => en[preset.nameKey])).toEqual([
      'Default',
      'Classic',
      'Compact',
      'Light',
      'Focus',
    ]);
  });

  it('gives each preset the board values', () => {
    expect(presetPatch('default')).toEqual({
      nav: 'G',
      tabs: true,
      rail: 'icons',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'compact',
    });
    expect(presetPatch('classic')).toEqual({
      nav: 'A',
      tabs: false,
      rail: 'labels',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'comfortable',
    });
    expect(presetPatch('compact')).toEqual({
      nav: 'B',
      tabs: false,
      rail: 'icons',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'compact',
    });
    expect(presetPatch('light')).toEqual({
      nav: 'A',
      tabs: false,
      rail: 'labels',
      navSide: 'start',
      topColour: 'cloud',
      railColour: 'cloud',
      density: 'comfortable',
    });
    expect(presetPatch('focus')).toEqual({
      nav: 'K',
      tabs: false,
      rail: 'hidden',
      navSide: 'start',
      topColour: 'cloud',
      railColour: 'cloud',
      density: 'comfortable',
    });
  });

  it('names the layout and the rail colour', () => {
    expect(defaultLayout.nav).toBe('G');
    expect(defaultLayout.railColour).toBe('teal');
    expect(layoutSchema.safeParse({ ...defaultLayout, nav: 'K' }).success).toBe(true);
    expect(layoutSchema.safeParse({ ...defaultLayout, nav: 'Z' }).success).toBe(false);
    expect(layoutSchema.safeParse({ ...defaultLayout, railColour: 'neon' }).success).toBe(false);
  });

  it('has a top bar colour and a rail colour, each from the chrome sets', () => {
    expect(defaultLayout.topColour).toBe('teal');
    for (const colour of chromeColourIds) {
      expect(
        layoutSchema.safeParse({ ...defaultLayout, topColour: colour, railColour: colour }).success,
      ).toBe(true);
    }
    expect(layoutSchema.safeParse({ ...defaultLayout, topColour: 'neon' }).success).toBe(false);
  });

  it('has a tabs bar that is on by default and only booleans are accepted', () => {
    expect(defaultLayout.tabs).toBe(true);
    expect(layoutSchema.safeParse({ ...defaultLayout, tabs: false }).success).toBe(true);
    expect(layoutSchema.safeParse({ ...defaultLayout, tabs: 'on' }).success).toBe(false);
    expect(mergeLayout(defaultLayout, { tabs: false }).tabs).toBe(false);
    expect(mergeLayout(mergeLayout(defaultLayout, { tabs: false }), { tabs: undefined }).tabs).toBe(
      false,
    );
  });

  it('#7 TC8 starts on the Default preset: the icon rail with fly-out panels under a teal top bar', () => {
    expect(activePreset(defaultLayout)).toBe('default');
    expect(mergeLayout(defaultLayout, presetPatch('default'))).toEqual(defaultLayout);
  });

  it('counts the tabs bar when matching a preset', () => {
    const classic = mergeLayout(defaultLayout, presetPatch('classic'));
    expect(activePreset({ ...classic, tabs: true })).toBeNull();
    expect(activePreset(mergeLayout(defaultLayout, presetPatch('default')))).toBe('default');
  });

  it('finds the preset a config matches, ignoring fields no preset names', () => {
    for (const preset of layoutPresets) {
      expect(activePreset(mergeLayout(defaultLayout, preset.patch))).toBe(preset.key);
    }
    const classic = mergeLayout(defaultLayout, presetPatch('classic'));
    expect(activePreset({ ...classic, theme: 'dark', siderWidth: 300, collapsed: true })).toBe(
      'classic',
    );
  });

  it('finds no preset once a field a preset names changes, or when none match', () => {
    const classic = mergeLayout(defaultLayout, presetPatch('classic'));
    expect(activePreset({ ...classic, density: 'spacious' })).toBeNull();
    expect(activePreset({ ...classic, rail: 'icons' })).toBeNull();
    expect(activePreset({ ...defaultLayout, tabs: false })).toBeNull();
  });
});
