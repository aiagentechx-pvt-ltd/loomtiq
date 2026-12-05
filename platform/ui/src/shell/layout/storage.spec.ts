import { describe, expect, it } from 'vitest';
import { defaultLayout } from './config';
import {
  hasStoredLayout,
  loadLayout,
  saveLayout,
  LAYOUT_STORAGE_KEY,
  type StoredLayout,
} from './storage';

const fallback: StoredLayout = { config: defaultLayout };
// The frame a stored layout was saved on, which fills the fields it lacks.
const savedOn = {
  ...defaultLayout,
  nav: 'A',
  rail: 'labels',
  tabs: false,
  topColour: 'ink',
  railColour: 'ink',
  siderWidth: 232,
} as const;
const V3 = 'loomtiq.layout.v3';

function reading(raw: string | null) {
  return { getItem: (key: string) => (key === LAYOUT_STORAGE_KEY ? raw : null) };
}

function fake(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null };
}

describe('layout storage', () => {
  it('#7 TC5 uses the versioned key', () => {
    expect(LAYOUT_STORAGE_KEY).toBe('loomtiq.layout.v4');
  });

  it('#7 TC1 gives the design shell when nothing is stored', () => {
    expect(loadLayout(fake({})).config).toEqual({
      ...defaultLayout,
      nav: 'G',
      rail: 'icons',
      topColour: 'teal',
      railColour: 'teal',
      tabs: true,
      statusBar: true,
      density: 'compact',
      theme: 'light',
    });
  });

  it('#7 TC3 loads a stored layout as saved, field for field', () => {
    const saved = {
      ...defaultLayout,
      nav: 'C',
      rail: 'labels',
      topColour: 'cloud',
      railColour: 'stone',
    };
    const storage = fake({ [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: saved, preset: null }) });
    expect(loadLayout(storage).config).toEqual(saved);
  });

  it('#7 TC4 gives labels to a v4 layout with no rail and to a v3 layout', () => {
    const noRail = fake({ [LAYOUT_STORAGE_KEY]: '{"config":{"nav":"B"},"preset":null}' });
    expect(loadLayout(noRail).config).toMatchObject({ nav: 'B', rail: 'labels' });
    const v3 = fake({ [V3]: JSON.stringify({ config: { moduleNav: 'panel' }, preset: null }) });
    expect(loadLayout(v3).config).toMatchObject({ nav: 'B', rail: 'labels' });
  });

  it('migrates a v3 layout', () => {
    const storage = fake({
      [V3]: JSON.stringify({
        config: { moduleNav: 'panel', tone: 'light', siderWidth: 300 },
      }),
    });
    const { config } = loadLayout(storage);
    expect(config).toMatchObject({ nav: 'B', railColour: 'cloud', siderWidth: 300 });
    expect('moduleNav' in config || 'tone' in config).toBe(false);
  });

  it('migrates v3 defaults to layout A with the ink rail', () => {
    const storage = fake({
      [V3]: JSON.stringify({ config: { moduleNav: 'bar', tone: 'ink' }, preset: 'classic' }),
    });
    expect(loadLayout(storage)).toEqual({
      config: savedOn,
    });
  });

  it('prefers v4 over v3', () => {
    const storage = fake({
      [V3]: JSON.stringify({ config: { moduleNav: 'panel' }, preset: null }),
      [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: { nav: 'A' }, preset: null }),
    });
    expect(loadLayout(storage).config.nav).toBe('A');
  });

  it('keeps the width and the layout it was saved on when a v3 value is not recognised', () => {
    const storage = fake({
      [V3]: JSON.stringify({ config: { moduleNav: 'weird', siderWidth: 300 }, preset: null }),
    });
    const { config } = loadLayout(storage);
    expect(config.nav).toBe('A');
    expect(config.siderWidth).toBe(300);
  });

  it('falls back to the defaults for an invalid v4 value beside a valid v3 value', () => {
    const storage = fake({
      [V3]: JSON.stringify({ config: { moduleNav: 'panel' }, preset: null }),
      [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: { nav: 'Z' }, preset: null }),
    });
    expect(loadLayout(storage)).toEqual(fallback);
  });

  it('counts a v3 value as stored', () => {
    expect(hasStoredLayout(fake({ [V3]: '{}' }))).toBe(true);
  });

  it('writes v4 only and leaves v3 alone', () => {
    const store = new Map<string, string>([[V3, '{}']]);
    saveLayout(fallback, { setItem: (k, v) => void store.set(k, v) });
    expect([...store.keys()].sort()).toEqual([LAYOUT_STORAGE_KEY, V3].sort());
    expect(store.get(V3)).toBe('{}');
  });

  it.each(['"Z"', '7', 'null'])('falls back to the defaults for nav %s', (nav) => {
    const storage = fake({ [LAYOUT_STORAGE_KEY]: `{"config":{"nav":${nav}}}` });
    expect(loadLayout(storage).config).toEqual(defaultLayout);
  });

  it('returns defaults for bad JSON, schema failures, null and non-objects', () => {
    expect(loadLayout(reading('{nope'))).toEqual(fallback);
    expect(loadLayout(reading(JSON.stringify({ config: { rail: 'wide' }, preset: null })))).toEqual(
      fallback,
    );
    expect(loadLayout(reading(null))).toEqual(fallback);
    expect(loadLayout(reading('42'))).toEqual(fallback);
    expect(loadLayout(reading('null'))).toEqual(fallback);
  });

  it('clamps an out-of-range width and keeps the rest of the stored layout', () => {
    const loaded = loadLayout(
      reading(
        JSON.stringify({
          config: { rail: 'icons', siderWidth: 9999, aside: { width: 10, open: true } },
          preset: null,
        }),
      ),
    );
    expect(loaded.config).toEqual({
      ...savedOn,
      rail: 'icons',
      siderWidth: 400,
      aside: { ...savedOn.aside, width: 280, open: true },
    });
  });

  it('still rejects a width of the wrong type and an unknown value', () => {
    expect(loadLayout(reading(JSON.stringify({ config: { siderWidth: '300' } })))).toEqual(
      fallback,
    );
    expect(loadLayout(reading(JSON.stringify({ config: { aside: { width: '300' } } })))).toEqual(
      fallback,
    );
    expect(loadLayout(reading(JSON.stringify({ config: { siderWidth: null } })))).toEqual(fallback);
    expect(
      loadLayout(reading(JSON.stringify({ config: { siderWidth: 9999, railColour: 'neon' } }))),
    ).toEqual(fallback);
  });

  it('fills in the top bar colour for a layout stored before it existed', () => {
    const storage = fake({
      [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: { railColour: 'cloud' }, preset: null }),
    });
    // Missing topColour is filled from the pre-ADR-0015 frame (savedOn), not the live default.
    expect(loadLayout(storage).config).toMatchObject({
      topColour: savedOn.topColour,
      railColour: 'cloud',
    });
  });

  it('fills in the tabs bar for a v4 layout stored before it existed', () => {
    const storage = fake({
      [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: { ...defaultLayout, tabs: undefined } }),
    });
    expect(loadLayout(storage).config).toEqual({ ...defaultLayout, tabs: false });
    const partial = fake({ [LAYOUT_STORAGE_KEY]: '{"config":{"rail":"icons"},"preset":null}' });
    expect(loadLayout(partial).config).toMatchObject({ rail: 'icons', tabs: false });
  });

  it('T02 TC7 fills in navPinned for a layout stored before it existed', () => {
    const storage = fake({
      [LAYOUT_STORAGE_KEY]: JSON.stringify({
        config: { rail: 'icons', nav: 'B', siderWidth: 300 },
        preset: null,
      }),
    });
    expect(loadLayout(storage).config).toMatchObject({
      rail: 'icons',
      nav: 'B',
      siderWidth: 300,
      navPinned: false,
    });
    expect(defaultLayout.nav).toBe('G');
    expect(defaultLayout.navPinned).toBe(false);
  });

  it('keeps a stored tabs bar and rejects one that is not a boolean', () => {
    expect(loadLayout(fake({ [LAYOUT_STORAGE_KEY]: '{"config":{"tabs":true}}' })).config.tabs).toBe(
      true,
    );
    expect(loadLayout(fake({ [LAYOUT_STORAGE_KEY]: '{"config":{"tabs":"on"}}' }))).toEqual(
      fallback,
    );
  });

  it.each(['"neon"', '7'])('falls back to the defaults for topColour %s', (value) => {
    const storage = fake({
      [LAYOUT_STORAGE_KEY]: `{"config":{"topColour":${value}},"preset":null}`,
    });
    expect(loadLayout(storage).config).toEqual(defaultLayout);
  });

  it('returns defaults when storage access throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadLayout(throwing)).toEqual(fallback);
  });

  it('fills missing fields from the frame the layout was saved on, not from the new default', () => {
    const loaded = loadLayout(reading(JSON.stringify({ config: { rail: 'icons' }, preset: null })));
    expect(loaded.config).toEqual({ ...savedOn, rail: 'icons' });
  });

  it('gives the default frame when nothing is stored', () => {
    expect(loadLayout(fake({})).config).toEqual(defaultLayout);
  });

  it('fills a partial aside from the defaults', () => {
    const loaded = loadLayout(
      reading(JSON.stringify({ config: { aside: { open: true } }, preset: null })),
    );
    expect(loaded.config.aside).toEqual({ ...defaultLayout.aside, open: true });
  });

  it('does not throw when setItem throws', () => {
    expect(() => {
      saveLayout(fallback, {
        setItem: () => {
          throw new Error('quota');
        },
      });
    }).not.toThrow();
  });

  it('round-trips', () => {
    const store = new Map<string, string>();
    const value: StoredLayout = {
      config: { ...defaultLayout, theme: 'dark', rail: 'hidden' },
    };
    saveLayout(value, { setItem: (k, v) => void store.set(k, v) });
    expect(loadLayout({ getItem: (k) => store.get(k) ?? null })).toEqual(value);
  });

  it('ignores a stored preset of any value and writes none', () => {
    const storage = fake({
      [LAYOUT_STORAGE_KEY]: JSON.stringify({ config: { nav: 'B' }, preset: 'mirrored' }),
    });
    const loaded = loadLayout(storage);
    expect(loaded.config.nav).toBe('B');
    expect('preset' in loaded).toBe(false);
    const store = new Map<string, string>();
    saveLayout(loaded, { setItem: (k, v) => void store.set(k, v) });
    expect(JSON.parse(store.get(LAYOUT_STORAGE_KEY) ?? '{}')).not.toHaveProperty('preset');
  });
});
