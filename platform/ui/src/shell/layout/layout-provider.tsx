import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { readMedia, UiKitProvider, useMediaQuery } from '../../provider/ui-provider';
import {
  activePreset,
  defaultLayout,
  layoutPresets,
  mergeLayout,
  type LayoutConfig,
  type LayoutPatch,
  type PresetKey,
} from './config';
import { hasStoredLayout, loadLayout, saveLayout } from './storage';

export interface LayoutApi {
  config: LayoutConfig;
  update(patch: LayoutPatch): void;
}

export interface LayoutDraftApi {
  /** The saved config when no draft is open. */
  draft: LayoutConfig;
  /** The draft differs from the saved config, ignoring collapsed, navPinned, siderWidth, aside.open and aside.width. */
  dirty: boolean;
  preset: PresetKey | null;
  set(patch: LayoutPatch): void;
  choose(key: PresetKey): void;
  save(): void;
  /** Saves the default layout, every field including aside mode, page chrome, status bar and resizable, but keeps the current collapsed, navPinned, siderWidth, aside.open and aside.width. The theme is dark when the operating system prefers dark at that moment, else light. */
  reset(): void;
  discard(): void;
  /** Restores the saved config and the draft as they were before the last save or reset. */
  undo(): void;
  canUndo: boolean;
}

interface Snapshot {
  saved: LayoutConfig;
  /** Null while no draft is open: the draft is then the saved config. */
  draft: LayoutConfig | null;
}

interface State extends Snapshot {
  previous: Snapshot | null;
}

const LayoutContext = createContext<LayoutApi | null>(null);
const DraftContext = createContext<LayoutDraftApi | null>(null);

export interface LayoutProviderProps {
  children: ReactNode;
  /** Where the layout is kept. Defaults to the browser's local storage. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  /** Applied over the defaults on a first load only, when nothing is stored yet. */
  initialLayout?: LayoutPatch;
}

/** The fields the shell changes as it is used, not the layout screen: reset and undo keep their current values. */
function viewFields(patch: LayoutPatch): LayoutPatch {
  return {
    collapsed: patch.collapsed,
    navPinned: patch.navPinned,
    siderWidth: patch.siderWidth,
    aside: { open: patch.aside?.open, width: patch.aside?.width },
  };
}

function differs(a: LayoutConfig, b: LayoutConfig): boolean {
  const {
    collapsed: _collapsed,
    navPinned: _navPinned,
    siderWidth: _siderWidth,
    aside,
    ...rest
  } = a;
  const { collapsed: _c, navPinned: _p, siderWidth: _s, aside: other, ...otherRest } = b;
  return (
    aside.mode !== other.mode ||
    (Object.keys(rest) as (keyof typeof rest)[]).some((key) => rest[key] !== otherRest[key])
  );
}

export function LayoutProvider({ children, storage, initialLayout }: LayoutProviderProps) {
  const [state, setState] = useState<State>(() => {
    const loaded = loadLayout(storage);
    const saved =
      !initialLayout || hasStoredLayout(storage)
        ? loaded.config
        : mergeLayout(loaded.config, initialLayout);
    return { saved, draft: null, previous: null };
  });

  useEffect(() => {
    saveLayout({ config: state.saved }, storage);
  }, [state.saved, storage]);

  const update = useCallback((patch: LayoutPatch) => {
    setState((current) => ({
      ...current,
      saved: mergeLayout(current.saved, patch),
      draft: current.draft && mergeLayout(current.draft, patch),
    }));
  }, []);

  const set = useCallback((patch: LayoutPatch) => {
    setState((current) => ({
      ...current,
      draft: mergeLayout(current.draft ?? current.saved, patch),
    }));
  }, []);
  const choose = useCallback(
    (key: PresetKey) => {
      const patch = layoutPresets.find((entry) => entry.key === key)?.patch ?? {};
      set(patch);
    },
    [set],
  );
  const save = useCallback(() => {
    setState((current) =>
      current.draft && differs(current.draft, current.saved)
        ? {
            saved: current.draft,
            draft: null,
            previous: { saved: current.saved, draft: current.draft },
          }
        : current,
    );
  }, []);
  const reset = useCallback(() => {
    setState((current) => ({
      saved: mergeLayout(defaultLayout, {
        ...viewFields(current.saved),
        theme: readMedia('(prefers-color-scheme: dark)') ? 'dark' : 'light',
      }),
      draft: null,
      previous: { saved: current.saved, draft: current.draft },
    }));
  }, []);
  const discard = useCallback(() => {
    setState((current) => ({ ...current, draft: null }));
  }, []);
  const undo = useCallback(() => {
    setState((current) => {
      if (!current.previous) {
        return current;
      }
      const keep = viewFields(current.saved);
      const { saved, draft } = current.previous;
      return {
        saved: mergeLayout(saved, keep),
        draft: draft && mergeLayout(draft, keep),
        previous: null,
      };
    });
  }, []);

  const layoutApi = useMemo<LayoutApi>(
    () => ({ config: state.saved, update }),
    [state.saved, update],
  );
  const draftApi = useMemo<LayoutDraftApi>(() => {
    const draft = state.draft ?? state.saved;
    return {
      draft,
      dirty: differs(draft, state.saved),
      preset: activePreset(draft),
      set,
      choose,
      save,
      reset,
      discard,
      undo,
      canUndo: state.previous !== null,
    };
  }, [state, set, choose, save, reset, discard, undo]);

  const scheme = useSchemeOf(state.saved.theme);
  return (
    <LayoutContext.Provider value={layoutApi}>
      <DraftContext.Provider value={draftApi}>
        <UiKitProvider colorScheme={scheme} density={state.saved.density}>
          {children}
        </UiKitProvider>
      </DraftContext.Provider>
    </LayoutContext.Provider>
  );
}

/** The layout, or null outside a `LayoutProvider`. */
export function useOptionalLayout(): LayoutApi | null {
  return useContext(LayoutContext);
}

export function useLayout(): LayoutApi {
  const api = useOptionalLayout();
  if (!api) {
    throw new Error('useLayout must be used inside a LayoutProvider');
  }
  return api;
}

export function useLayoutDraft(): LayoutDraftApi {
  const api = useContext(DraftContext);
  if (!api) {
    throw new Error('useLayoutDraft must be used inside a LayoutProvider');
  }
  return api;
}

/** The colour scheme a layout theme draws in: `system` follows the operating system, live. */
export function useSchemeOf(theme: LayoutConfig['theme']): 'light' | 'dark' {
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  return theme === 'system' ? (dark ? 'dark' : 'light') : theme;
}
