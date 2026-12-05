import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout, type LayoutPatch } from './config';
import { LayoutProvider, useLayout, useLayoutDraft, useOptionalLayout } from './layout-provider';
import { useUiKit } from '../../provider/use-ui';
import { LAYOUT_STORAGE_KEY } from './storage';

type Api = ReturnType<typeof useLayout>;
type DraftApi = ReturnType<typeof useLayoutDraft>;

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

function setup(storage = memoryStorage(), initialLayout?: LayoutPatch) {
  const ref: { api?: Api; draft?: DraftApi; mounts: number } = { mounts: 0 };
  function Probe() {
    ref.api = useLayout();
    ref.draft = useLayoutDraft();
    return null;
  }
  function Child() {
    // counted in an effect so a remount is visible
    return (
      <span
        ref={() => {
          ref.mounts += 1;
        }}
      />
    );
  }
  const view = render(
    <LayoutProvider storage={storage} initialLayout={initialLayout}>
      <Probe />
      <Child />
    </LayoutProvider>,
  );
  const api = () => {
    if (!ref.api) {
      throw new Error('no api');
    }
    return ref.api;
  };
  const draft = () => {
    if (!ref.draft) {
      throw new Error('no draft api');
    }
    return ref.draft;
  };
  return { api, draft, storage, view, ref };
}

const stored = (storage: ReturnType<typeof memoryStorage>) =>
  JSON.parse(storage.map.get(LAYOUT_STORAGE_KEY) ?? 'null') as {
    config: Record<string, unknown>;
  };

afterEach(cleanup);

describe('LayoutProvider', () => {
  it('starts with no draft: draft is the saved layout and not dirty', () => {
    const { api, draft } = setup();
    expect(api().config).toEqual(defaultLayout);
    expect(draft().draft).toEqual(defaultLayout);
    expect(draft().dirty).toBe(false);
    expect(draft().canUndo).toBe(false);
  });

  it('set changes only the draft until it is saved', () => {
    const { api, draft, storage } = setup();
    const before = storage.map.get(LAYOUT_STORAGE_KEY);
    act(() => {
      draft().set({ density: 'spacious' });
    });
    expect(draft().draft.density).toBe('spacious');
    expect(draft().dirty).toBe(true);
    expect(api().config).toEqual(defaultLayout);
    expect(storage.map.get(LAYOUT_STORAGE_KEY)).toBe(before);
  });

  it('save makes the draft the layout, clears dirty, writes storage and allows undo', () => {
    const { api, draft, storage } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      draft().save();
    });
    expect(api().config).toEqual({ ...defaultLayout, density: 'spacious' });
    expect(draft().dirty).toBe(false);
    expect(draft().canUndo).toBe(true);
    expect(stored(storage).config['density']).toBe('spacious');
  });

  it('undo after save restores the layout, the draft and storage, once', () => {
    const { api, draft, storage } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      draft().save();
    });
    act(() => {
      draft().undo();
    });
    expect(api().config).toEqual(defaultLayout);
    expect(draft().draft.density).toBe('spacious');
    expect(draft().dirty).toBe(true);
    expect(stored(storage).config['density']).toBe(defaultLayout.density);
    expect(draft().canUndo).toBe(false);
    act(() => {
      draft().undo();
    });
    expect(api().config).toEqual(defaultLayout);
    expect(draft().draft.density).toBe('spacious');
  });

  it('a later set keeps the undo available', () => {
    const { draft } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      draft().save();
    });
    act(() => {
      draft().set({ rail: 'icons' });
    });
    expect(draft().canUndo).toBe(true);
  });

  it('reset gives the defaults but keeps the width, and undo restores', () => {
    const { api, draft } = setup();
    act(() => {
      api().update({ siderWidth: 300, collapsed: true, aside: { open: true, width: 400 } });
    });
    act(() => {
      draft().set({ rail: 'hidden', theme: 'dark' });
    });
    act(() => {
      draft().save();
    });
    const saved = api().config;
    act(() => {
      draft().reset();
    });
    expect(api().config).toEqual({
      ...defaultLayout,
      siderWidth: 300,
      collapsed: true,
      aside: { ...defaultLayout.aside, open: true, width: 400 },
    });
    expect(draft().draft).toEqual(api().config);
    expect(draft().dirty).toBe(false);
    act(() => {
      draft().undo();
    });
    expect(api().config).toEqual(saved);
  });

  it('#7 TC7 resets a layout saved as C to the design shell, keeping only the view fields', () => {
    const { api, draft } = setup();
    act(() => {
      api().update({ siderWidth: 300, collapsed: true, aside: { open: true, width: 400 } });
    });
    act(() => {
      draft().set({ nav: 'C', rail: 'labels', topColour: 'cloud', railColour: 'stone' });
    });
    act(() => {
      draft().save();
    });
    act(() => {
      draft().reset();
    });
    expect(api().config).toEqual({
      ...defaultLayout,
      nav: 'G',
      rail: 'icons',
      topColour: 'teal',
      railColour: 'teal',
      siderWidth: 300,
      collapsed: true,
      aside: { ...defaultLayout.aside, open: true, width: 400 },
    });
  });

  describe('reset and the operating system theme', () => {
    const original = window.matchMedia;
    afterEach(() => {
      window.matchMedia = original;
    });
    const osPrefers = (dark: boolean) => {
      window.matchMedia = ((query: string) => ({
        matches: dark && query === '(prefers-color-scheme: dark)',
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })) as unknown as typeof window.matchMedia;
    };

    it('saves dark when the system prefers dark at the moment of Reset', () => {
      osPrefers(false);
      const { api, draft } = setup();
      osPrefers(true);
      act(() => {
        draft().reset();
      });
      expect(api().config.theme).toBe('dark');
      expect(defaultLayout.theme).toBe('light');
    });

    it('saves light when the system prefers light', () => {
      osPrefers(false);
      const { api, draft } = setup();
      act(() => {
        draft().set({ theme: 'dark' });
      });
      act(() => {
        draft().save();
      });
      act(() => {
        draft().reset();
      });
      expect(api().config.theme).toBe('light');
    });

    it('saves light when there is no matchMedia', () => {
      const { api, draft } = setup();
      act(() => {
        draft().set({ theme: 'dark' });
      });
      act(() => {
        draft().save();
      });
      Object.defineProperty(window, 'matchMedia', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      act(() => {
        draft().reset();
      });
      expect(api().config.theme).toBe('light');
    });

    it('undo after a dark Reset restores the earlier theme and keeps the view fields', () => {
      osPrefers(false);
      const { api, draft } = setup();
      act(() => {
        api().update({ siderWidth: 300, collapsed: true });
      });
      osPrefers(true);
      act(() => {
        draft().reset();
      });
      expect(api().config.theme).toBe('dark');
      expect(api().config.siderWidth).toBe(300);
      expect(api().config.collapsed).toBe(true);
      act(() => {
        draft().undo();
      });
      expect(api().config.theme).toBe('light');
      expect(api().config.siderWidth).toBe(300);
    });
  });

  it('discard returns the draft to the saved layout', () => {
    const { api, draft } = setup();
    act(() => {
      draft().set({ rail: 'icons' });
    });
    act(() => {
      draft().discard();
    });
    expect(draft().draft).toEqual(api().config);
    expect(draft().dirty).toBe(false);
  });

  it('update reaches the saved layout and a dirty draft, and leaves dirty as it was', () => {
    const { api, draft } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      api().update({ siderWidth: 300 });
    });
    expect(api().config.siderWidth).toBe(300);
    expect(draft().draft.siderWidth).toBe(300);
    expect(draft().dirty).toBe(true);
    act(() => {
      draft().save();
    });
    expect(api().config.siderWidth).toBe(300);
  });

  it('update of collapsed, navPinned, width or the side panel alone never makes the draft dirty', () => {
    const { api, draft } = setup();
    act(() => {
      api().update({ collapsed: true });
      api().update({ navPinned: true });
    });
    expect(draft().dirty).toBe(false);
    expect(api().config.navPinned).toBe(true);
    act(() => {
      draft().set({ rail: 'icons' });
    });
    act(() => {
      draft().set({ rail: defaultLayout.rail });
    });
    act(() => {
      api().update({ collapsed: false, siderWidth: 250, aside: { open: true, width: 400 } });
    });
    expect(draft().dirty).toBe(false);
  });

  it('undo keeps the current width, fold and side panel state', () => {
    const { api, draft, storage } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      draft().save();
    });
    act(() => {
      api().update({ siderWidth: 300, collapsed: true });
    });
    act(() => {
      draft().undo();
    });
    expect(api().config).toEqual({ ...defaultLayout, siderWidth: 300, collapsed: true });
    expect(draft().draft).toEqual({
      ...defaultLayout,
      density: 'spacious',
      siderWidth: 300,
      collapsed: true,
    });
    expect(stored(storage).config['siderWidth']).toBe(300);
  });

  it('update reaches an open draft for every field, and leaves dirty as it was', () => {
    const { api, draft } = setup();
    act(() => {
      draft().set({ density: 'spacious' });
    });
    act(() => {
      api().update({ theme: 'dark' });
    });
    expect(api().config.theme).toBe('dark');
    expect(draft().draft.theme).toBe('dark');
    expect(draft().dirty).toBe(true);
    act(() => {
      draft().save();
    });
    expect(api().config.theme).toBe('dark');
  });

  it('save does nothing without a change: no undo entry and no write', () => {
    const { api, draft, storage } = setup();
    const writes = vi.spyOn(storage, 'setItem');
    act(() => {
      draft().save();
    });
    act(() => {
      draft().choose('compact');
    });
    act(() => {
      draft().set(defaultLayout);
    });
    expect(draft().dirty).toBe(false);
    const before = writes.mock.calls.length;
    act(() => {
      draft().save();
    });
    expect(draft().canUndo).toBe(false);
    expect(api().config).toEqual(defaultLayout);
    expect(writes.mock.calls.length).toBe(before);
  });

  it('choose names the preset, which survives fields no preset has and clears on others', () => {
    const { draft } = setup();
    act(() => {
      draft().choose('compact');
    });
    expect(draft().preset).toBe('compact');
    expect(draft().dirty).toBe(true);
    act(() => {
      draft().set({ theme: 'dark' });
    });
    expect(draft().preset).toBe('compact');
    act(() => {
      draft().set({ rail: 'labels' });
    });
    expect(draft().preset).toBeNull();
  });

  it('keeps the theme of the saved layout until Save', () => {
    const { draft } = setup();
    act(() => {
      draft().set({ theme: 'dark' });
    });
    expect(document.documentElement.style.colorScheme).toBe('light');
    act(() => {
      draft().save();
    });
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('persists updates', () => {
    const { api, storage } = setup();
    act(() => {
      api().update({ density: 'spacious' });
    });
    expect(stored(storage).config['density']).toBe('spacious');
  });

  it('loads a stored layout', () => {
    const storage = memoryStorage();
    storage.map.set(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { rail: 'icons' } }));
    const { api } = setup(storage);
    expect(api().config.rail).toBe('icons');
  });

  it('writes no preset', () => {
    const { draft, storage } = setup();
    act(() => {
      draft().choose('compact');
    });
    act(() => {
      draft().save();
    });
    expect(stored(storage)).not.toHaveProperty('preset');
  });

  it('does not remount children on change', () => {
    const { api, draft, ref } = setup();
    const before = ref.mounts;
    act(() => {
      api().update({ theme: 'dark', density: 'spacious' });
    });
    act(() => {
      draft().set({ rail: 'icons' });
      draft().save();
    });
    expect(ref.mounts).toBe(before);
  });

  it('seeds a first load from initialLayout', () => {
    const { api, storage } = setup(memoryStorage(), { collapsed: true });
    expect(api().config).toEqual({ ...defaultLayout, collapsed: true });
    expect(stored(storage).config['collapsed']).toBe(true);
  });

  it('ignores initialLayout once a layout is stored, even an unreadable one', () => {
    const existing = memoryStorage();
    existing.map.set(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { rail: 'icons' } }));
    expect(setup(existing, { collapsed: true }).api().config.collapsed).toBe(false);
    cleanup();
    const corrupt = memoryStorage();
    corrupt.map.set(LAYOUT_STORAGE_KEY, '{not json');
    expect(setup(corrupt, { collapsed: true }).api().config).toEqual(defaultLayout);
  });

  it('starts on the defaults when storage cannot be read', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => undefined,
    };
    const { api } = setup(broken as unknown as ReturnType<typeof memoryStorage>, {
      collapsed: true,
    });
    expect(api().config).toEqual(defaultLayout);
  });

  it('gives null from useOptionalLayout outside the provider', () => {
    let seen: unknown = 'unset';
    function Bare() {
      seen = useOptionalLayout();
      return null;
    }
    render(<Bare />);
    expect(seen).toBeNull();
  });

  it('throws outside the provider', () => {
    function Bare() {
      useLayout();
      return null;
    }
    expect(() => render(<Bare />)).toThrow(/LayoutProvider/);
    function BareDraft() {
      useLayoutDraft();
      return null;
    }
    expect(() => render(<BareDraft />)).toThrow(/LayoutProvider/);
  });

  describe('the System theme', () => {
    const original = window.matchMedia;
    afterEach(() => {
      window.matchMedia = original;
    });

    function schemeWith(dark: boolean, theme: 'light' | 'dark' | 'system') {
      const listeners: (() => void)[] = [];
      const media = { matches: dark };
      window.matchMedia = ((query: string) => ({
        get matches() {
          return query === '(prefers-color-scheme: dark)' && media.matches;
        },
        media: query,
        addEventListener: (_: string, listener: () => void) => listeners.push(listener),
        removeEventListener: () => undefined,
      })) as unknown as typeof window.matchMedia;
      const seen: { scheme?: string } = {};
      function Scheme() {
        seen.scheme = useUiKit().colorScheme;
        return null;
      }
      render(
        <LayoutProvider storage={memoryStorage()} initialLayout={{ theme }}>
          <Scheme />
        </LayoutProvider>,
      );
      const flip = (next: boolean) =>
        act(() => {
          media.matches = next;
          listeners.forEach((listener) => listener());
        });
      return { seen, flip };
    }

    it('follows the operating system, and changes with it', () => {
      const { seen, flip } = schemeWith(true, 'system');
      expect(seen.scheme).toBe('dark');
      flip(false);
      expect(seen.scheme).toBe('light');
    });

    it('keeps a chosen Light or Dark whatever the operating system prefers', () => {
      expect(schemeWith(true, 'light').seen.scheme).toBe('light');
      cleanup();
      expect(schemeWith(false, 'dark').seen.scheme).toBe('dark');
    });
  });
});
