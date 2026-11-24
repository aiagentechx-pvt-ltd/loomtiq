import { NAV_PIN_KEY, layoutFromPin } from './nav-pin';

function storageWith(pin: string | null) {
  return { getItem: (key: string) => (key === NAV_PIN_KEY ? pin : null) };
}

const originalMatchMedia = window.matchMedia;

/** Only `(min-width: Npx)` queries match, at the given width. */
function viewport(width: number) {
  window.matchMedia = ((query: string) => {
    const found = /^\(min-width: (\d+)px\)$/.exec(query);
    return { matches: found ? width >= Number(found[1]) : false, media: query };
  }) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe('nav pin', () => {
  it('follows an explicit pin at any width', () => {
    expect(layoutFromPin(storageWith('true'), true)).toEqual({ collapsed: true });
    expect(layoutFromPin(storageWith('false'), false)).toEqual({ collapsed: false });
  });

  it('folds below 1600px when there is no pin', () => {
    viewport(1599);
    expect(layoutFromPin(storageWith(null))).toEqual({ collapsed: true });
    viewport(1600);
    expect(layoutFromPin(storageWith(null))).toEqual({ collapsed: false });
    expect(layoutFromPin(storageWith('yes'), true)).toEqual({ collapsed: false });
    expect(layoutFromPin(null, false)).toEqual({ collapsed: true });
  });

  it('seeds the dark theme when the operating system is dark, and nothing when it is light', () => {
    expect(layoutFromPin(storageWith(null), true, true)).toEqual({
      collapsed: false,
      theme: 'dark',
    });
    expect(layoutFromPin(storageWith('true'), true, true)).toEqual({
      collapsed: true,
      theme: 'dark',
    });
    expect(layoutFromPin(storageWith(null), true, false)).toEqual({ collapsed: false });
  });

  it('reads the colour scheme from the operating system by default', () => {
    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
    })) as unknown as typeof window.matchMedia;
    expect(layoutFromPin(storageWith(null))).toEqual({ collapsed: true, theme: 'dark' });
    viewport(1600);
    expect(layoutFromPin(storageWith(null))).toEqual({ collapsed: false });
  });

  it('falls back to the viewport when storage cannot be read', () => {
    const blocked = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(layoutFromPin(blocked, true)).toEqual({ collapsed: false });
    expect(layoutFromPin(blocked, false)).toEqual({ collapsed: true });
  });
});
