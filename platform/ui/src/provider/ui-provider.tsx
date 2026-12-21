import { ConfigProvider } from 'antd';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildTheme } from '../theme/themes';
import { loomtiqTheme, type ColorScheme, type Density } from '../theme/palette';
import { extraCssVariables } from '../theme/extra';
import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/noto-sans-sinhala/wght.css';
import '@fontsource-variable/noto-sans-tamil/wght.css';
import '@fontsource-variable/noto-sans-bengali/wght.css';
import '@fontsource-variable/noto-sans-devanagari/wght.css';
import '../theme/focus.css';
import 'antd/dist/reset.css';
import { UiKitContext } from './ui-context';

export interface UiKitProviderProps {
  /** Branch IANA zone. UTC values are formatted in this zone. Nested: the parent's. */
  timeZone?: string;
  /** Colour scheme. 'system' follows the operating system setting. Nested: the parent's. */
  colorScheme?: ColorScheme | 'system';
  /** Control and grid density. Nested: the parent's. */
  density?: Density;
  children: ReactNode;
}

/** Whether a media query matches now; false where there is no `matchMedia`. */
export function readMedia(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false;
}

/** Follows a media query from the first render, so the first paint already matches it. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => readMedia(query));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const list = window.matchMedia(query);
    const update = () => {
      setMatches(list.matches);
    };
    update();
    list.addEventListener('change', update);
    return () => {
      list.removeEventListener('change', update);
    };
  }, [query]);
  return matches;
}

/** The page outside the provider: html colour scheme, body colours and language. */
function useDocumentLook(enabled: boolean, scheme: ColorScheme) {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const root = document.documentElement;
    const { body } = document;
    const before = {
      colorScheme: root.style.colorScheme,
      background: body.style.backgroundColor,
      color: body.style.color,
    };
    const c = loomtiqTheme[scheme];
    root.style.colorScheme = scheme;
    body.style.backgroundColor = c.canvas;
    body.style.color = c.text;
    return () => {
      root.style.colorScheme = before.colorScheme;
      body.style.backgroundColor = before.background;
      body.style.color = before.color;
    };
  }, [enabled, scheme]);
  useEffect(() => {
    if (enabled) {
      document.documentElement.lang = 'en';
    }
  }, [enabled]);
}

export function UiKitProvider({ timeZone, colorScheme, density, children }: UiKitProviderProps) {
  const parent = useContext(UiKitContext);
  const nested = parent.hasProvider;
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const requested = colorScheme ?? (nested ? parent.colorScheme : 'system');
  const scheme: ColorScheme = requested === 'system' ? (systemDark ? 'dark' : 'light') : requested;
  const zone = timeZone ?? (nested ? parent.timeZone : 'UTC');
  const resolvedDensity = density ?? (nested ? parent.density : 'compact');
  const motion = !reducedMotion;
  const theme = useMemo(
    () => buildTheme(scheme, resolvedDensity, { motion }),
    [scheme, resolvedDensity, motion],
  );
  const cssVariables = useMemo(
    () => ({ ...extraCssVariables(scheme, resolvedDensity), colorScheme: scheme }),
    [scheme, resolvedDensity],
  );
  const context = useMemo(
    () => ({
      timeZone: zone,
      colorScheme: scheme,
      density: resolvedDensity,
      motion,
      hasProvider: true,
    }),
    [zone, scheme, resolvedDensity, motion],
  );
  useDocumentLook(!nested, scheme);

  return (
    <UiKitContext.Provider value={context}>
      <ConfigProvider theme={theme}>
        <div
          className="lq-root"
          data-color-scheme={scheme}
          data-density={resolvedDensity}
          style={cssVariables}
        >
          {children}
        </div>
      </ConfigProvider>
    </UiKitContext.Provider>
  );
}
