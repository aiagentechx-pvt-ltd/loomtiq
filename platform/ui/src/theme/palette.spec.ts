import { describe, expect, it } from 'vitest';
import { chromeColourIds, chromeSet } from './palette';

describe('chrome colour sets', () => {
  it.each(
    chromeColourIds.flatMap((id) => (['light', 'dark'] as const).map((s) => [id, s] as const)),
  )('%s in %s has every value', (id, scheme) => {
    const set = chromeSet(id, scheme);
    for (const key of [
      'bg',
      'text',
      'textActive',
      'marker',
      'hover',
      'border',
      'field',
      'fieldBorder',
      'disabled',
      'onMarker',
      'current',
      'buttonHover',
    ] as const) {
      expect(set[key], key).toMatch(/^(#[0-9A-F]{6}|rgba\(\d+,\d+,\d+,0?\.\d+\))$/);
    }
  });

  it.each(
    chromeColourIds
      .filter((id) => id !== 'ink')
      .flatMap((id) => (['light', 'dark'] as const).map((s) => [id, s] as const)),
  )('%s in %s gives the chip hover and pressed fills', (id, scheme) => {
    const set = chromeSet(id, scheme);
    for (const key of ['fieldHover', 'fieldActive'] as const) {
      expect(set[key], key).toMatch(/^(#[0-9A-F]{6}|rgba\(\d+,\d+,\d+,0?\.\d+\))$/);
    }
  });

  it('leaves the chip hover and pressed fills of Ink to the dark theme', () => {
    for (const scheme of ['light', 'dark'] as const) {
      expect(chromeSet('ink', scheme).fieldHover).toBeUndefined();
      expect(chromeSet('ink', scheme).fieldActive).toBeUndefined();
    }
  });

  it('keeps Ink as the shipped chrome', () => {
    expect(chromeSet('ink', 'light')).toMatchObject({
      bg: '#15272B',
      text: '#B0C0C2',
      textActive: '#FFFFFF',
      marker: '#E4BD73',
      onDark: true,
    });
    expect(chromeSet('ink', 'dark')).toMatchObject({
      bg: '#0B1618',
      border: '#21373B',
      onDark: true,
    });
  });

  it('pins the board values that do not depend on contrast', () => {
    expect(chromeSet('cloud', 'light')).toMatchObject({ bg: '#FFFFFF', onDark: false });
    expect(chromeSet('cloud', 'dark')).toMatchObject({ bg: '#192C30', onDark: true });
    expect(chromeSet('mist', 'light').bg).toBe('#E6F6F8');
    expect(chromeSet('mist', 'dark').bg).toBe('#12302F');
    expect(chromeSet('deep', 'light').bg).toBe('#146F7E');
    expect(chromeSet('bright', 'dark')).toMatchObject({ bg: '#35B3C7', onDark: false });
    expect(chromeSet('dark-teal', 'light').bg).toBe('#0B3A42');
    expect(chromeSet('graphite', 'dark').bg).toBe('#1D2425');
    expect(chromeSet('stone', 'light')).toMatchObject({ bg: '#F4F7F7', onDark: false });
    expect(chromeSet('stone', 'dark')).toMatchObject({ bg: '#0B1618', onDark: true });
    for (const colour of ['cloud', 'mist', 'stone'] as const) {
      expect(chromeSet(colour, 'light').current).toBe('#146F7E');
      expect(chromeSet(colour, 'dark').current).toBe('#7DD5E1');
    }
  });

  it('gives Ink the colours it draws today for the fields the board does not name', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const ink = chromeSet('ink', scheme);
      expect(ink.onMarker).toBe(ink.bg);
      expect(ink.current).toBe(ink.textActive);
    }
  });
});
