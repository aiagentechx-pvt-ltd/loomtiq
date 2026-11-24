import { describe, expect, it } from 'vitest';
import {
  OPEN_SCREENS_KEY,
  closeScreen,
  homeScreenKey,
  neighbourKey,
  openScreen,
  readOpenScreens,
  writeOpenScreens,
} from './open-screens';

describe('open screens', () => {
  it('opens a screen at the end and never twice', () => {
    expect(openScreen(['a'], 'b')).toEqual(['a', 'b']);
    const list = ['a', 'b'];
    expect(openScreen(list, 'a')).toBe(list);
  });

  it('closes a screen and leaves the rest in order', () => {
    expect(closeScreen(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    const list = ['a'];
    expect(closeScreen(list, 'z')).toBe(list);
  });

  it('never closes My Home', () => {
    const list = [homeScreenKey, 'a'];
    expect(closeScreen(list, homeScreenKey)).toBe(list);
  });

  it('picks the next screen as the neighbour, else the previous, else nothing', () => {
    expect(neighbourKey(['a', 'b', 'c'], 'b')).toBe('c');
    expect(neighbourKey(['a', 'b', 'c'], 'c')).toBe('b');
    expect(neighbourKey(['a'], 'a')).toBeUndefined();
    expect(neighbourKey(['a', 'b'], 'z')).toBeUndefined();
  });
});

describe('open screens storage', () => {
  const reading = (raw: string | null) => ({ getItem: () => raw });

  it('round-trips through the key', () => {
    const map = new Map<string, string>();
    writeOpenScreens(['a', 'b'], { setItem: (k, v) => void map.set(k, v) });
    expect(map.has(OPEN_SCREENS_KEY)).toBe(true);
    expect(readOpenScreens({ getItem: (k) => map.get(k) ?? null })).toEqual(['a', 'b']);
  });

  it.each([null, '', 'not json', '{"a":1}', '7', 'null'])('reads %j as empty', (raw) => {
    expect(readOpenScreens(reading(raw))).toEqual([]);
  });

  it('keeps only distinct, non-empty strings', () => {
    expect(readOpenScreens(reading('["a",3,null,"a","",{"x":1},"b"]'))).toEqual(['a', 'b']);
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(readOpenScreens(broken)).toEqual([]);
    expect(() => writeOpenScreens(['a'], broken)).not.toThrow();
  });
});
