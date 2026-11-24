type Listener = (event: { matches: boolean }) => void;

/**
 * A `matchMedia` stand-in with a settable width. Only `(min-width: Npx)` queries can match,
 * so colour-scheme and motion queries stay off. `resize` notifies every listener, as antd's
 * breakpoint observer expects.
 */
export function installViewport(initialWidth: number) {
  const original = window.matchMedia;
  let width = initialWidth;
  const listeners = new Map<string, Set<Listener>>();
  const matches = (query: string) => {
    const found = /^\(min-width: (\d+)px\)$/.exec(query);
    return found ? width >= Number(found[1]) : false;
  };
  window.matchMedia = ((query: string) =>
    ({
      get matches() {
        return matches(query);
      },
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener(_type: string, listener: Listener) {
        const set = listeners.get(query) ?? new Set<Listener>();
        set.add(listener);
        listeners.set(query, set);
      },
      removeEventListener(_type: string, listener: Listener) {
        listeners.get(query)?.delete(listener);
      },
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
  return {
    resize(next: number) {
      width = next;
      for (const [query, set] of listeners) {
        for (const listener of [...set]) {
          listener({ matches: matches(query) });
        }
      }
    },
    restore() {
      window.matchMedia = original;
    },
  };
}
