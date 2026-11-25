import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { shellMetrics } from '../../theme/shell-metrics';
import type { LayoutPatch } from './config';
import type { NavLayoutChrome } from './nav-layouts';
import { FLY_HOVER_DELAY_MS, type NavFly } from './parts/types';

export interface UseFlyPinOptions {
  /** The row has a fly region and the viewport is wide enough to show it. */
  flyEnabled: boolean;
  flyPin: boolean;
  navPinned: boolean;
  preview: boolean;
  autoFold: boolean;
  narrow: boolean;
  currentModuleKey: string | undefined;
  onConfigChange(patch: LayoutPatch): void;
}

export interface UseFlyPinResult {
  fly: NavFly | undefined;
  flyRegion: RefObject<HTMLDivElement | null>;
  flyPushes: boolean;
  /** Clears an unpinned fly when the user navigates. */
  clearFlyOnNavigate(): void;
}

/** Applies the folded item height from row chrome when the viewport is below 1280 px. */
export function chromeForViewport(
  rowChrome: NavLayoutChrome | undefined,
  autoFold: boolean,
): NavLayoutChrome | undefined {
  if (rowChrome === undefined) {
    return undefined;
  }
  const itemMinHeight =
    autoFold && rowChrome.railItemMinHeightFolded !== undefined
      ? rowChrome.railItemMinHeightFolded
      : rowChrome.railItemMinHeight;
  if (itemMinHeight === undefined) {
    return rowChrome;
  }
  return { ...rowChrome, railItemMinHeight: itemMinHeight };
}

function useFlyTimers() {
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  useEffect(() => () => clear(), [clear]);
  return { openTimer, closeTimer, clear };
}

type FlyModuleSetter = (key: string | undefined) => void;

/** Opens the current module when a saved pin is on and nothing is open yet. */
function usePinnedFlyOpen(options: {
  navPinned: boolean;
  flyModule: string | undefined;
  currentModuleKey: string | undefined;
  setFlyModule: FlyModuleSetter;
}): void {
  const { navPinned, flyModule, currentModuleKey, setFlyModule } = options;
  useEffect(() => {
    if (navPinned && flyModule === undefined && currentModuleKey) {
      setFlyModule(currentModuleKey);
    }
  }, [navPinned, flyModule, currentModuleKey, setFlyModule]);
}

/** A press outside the layer and its opener closes an unpinned panel. */
function useOutsideFlyClose(options: {
  flyModule: string | undefined;
  navPinned: boolean;
  flyRegion: RefObject<HTMLDivElement | null>;
  flyOpener: RefObject<HTMLElement | null>;
  clearTimers: () => void;
  setFlyModule: FlyModuleSetter;
  setByPointer: (value: boolean) => void;
}): void {
  const { flyModule, navPinned, flyRegion, flyOpener, clearTimers, setFlyModule, setByPointer } =
    options;
  useEffect(() => {
    if (flyModule === undefined || navPinned) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!flyRegion.current?.contains(target) && !flyOpener.current?.contains(target)) {
        clearTimers();
        setByPointer(false);
        setFlyModule(undefined);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [flyModule, navPinned, flyRegion, flyOpener, clearTimers, setFlyModule, setByPointer]);
}

interface FlySession {
  flyModule: string | undefined;
  setFlyModule: (value: string | undefined | ((open: string | undefined) => string | undefined)) => void;
  byPointer: boolean;
  setByPointer: (value: boolean) => void;
  flyOpener: RefObject<HTMLElement | null>;
  clearTimers: () => void;
  openTimer: RefObject<ReturnType<typeof setTimeout> | null>;
  closeTimer: RefObject<ReturnType<typeof setTimeout> | null>;
  flyPin: boolean;
  navPinned: boolean;
  preview: boolean;
  currentModuleKey: string | undefined;
  onConfigChange(patch: LayoutPatch): void;
}

function toggleFly(session: FlySession, key: string, from: HTMLElement | null): void {
  session.clearTimers();
  session.flyOpener.current = from;
  // A click on a module the pointer opened keeps it open and hands it to the keyboard.
  const keep = session.byPointer && session.flyModule === key;
  session.setByPointer(false);
  if (!session.flyPin) {
    session.setFlyModule((open) => (open === key && !keep ? undefined : key));
    return;
  }
  if (session.navPinned && session.flyModule === key) {
    session.setFlyModule(undefined);
    if (!session.preview) {
      session.onConfigChange({ navPinned: false });
    }
    return;
  }
  session.setFlyModule(key);
  if (!session.preview) {
    session.onConfigChange({ navPinned: true });
  }
}

function previewFly(session: FlySession, key: string, from: HTMLElement | null): void {
  if (!session.flyPin || session.navPinned || session.preview) {
    return;
  }
  // A layer opened by click or keyboard stays put until it is closed.
  if (session.flyModule !== undefined && !session.byPointer) {
    return;
  }
  session.clearTimers();
  session.openTimer.current = setTimeout(() => {
    session.flyOpener.current = from;
    session.setByPointer(true);
    session.setFlyModule(key);
  }, FLY_HOVER_DELAY_MS);
}

function clearFlyPreview(session: FlySession): void {
  if (!session.flyPin || session.navPinned || session.preview) {
    return;
  }
  session.clearTimers();
  if (session.flyModule !== undefined && !session.byPointer) {
    return;
  }
  session.closeTimer.current = setTimeout(() => {
    session.setByPointer(false);
    session.setFlyModule(undefined);
  }, FLY_HOVER_DELAY_MS);
}

function holdFlyPreview(session: FlySession): void {
  if (!session.flyPin || session.navPinned) {
    return;
  }
  session.clearTimers();
}

function closeFly(session: FlySession, restoreFocus: boolean): void {
  if (session.navPinned) {
    return;
  }
  session.clearTimers();
  session.setByPointer(false);
  session.setFlyModule(undefined);
  if (restoreFocus) {
    session.flyOpener.current?.focus();
  }
}

function pinFly(session: FlySession, moduleKey: string | undefined): void {
  session.clearTimers();
  session.setByPointer(false);
  const key = moduleKey ?? session.flyModule ?? session.currentModuleKey;
  if (key) {
    session.setFlyModule(key);
  }
  if (!session.preview) {
    session.onConfigChange({ navPinned: true });
  }
}

function unpinFly(session: FlySession, restoreFocus: boolean): void {
  session.clearTimers();
  session.setByPointer(false);
  session.setFlyModule(undefined);
  if (!session.preview) {
    session.onConfigChange({ navPinned: false });
  }
  if (restoreFocus) {
    session.flyOpener.current?.focus();
  }
}

function buildNavFly(session: FlySession, flyPushes: boolean): NavFly {
  return {
    module: session.preview ? session.currentModuleKey : session.flyModule,
    pinned: session.navPinned,
    pushes: flyPushes,
    still: session.preview,
    byPointer: session.byPointer,
    toggle: (key, from) => toggleFly(session, key, from),
    preview: (key, from) => previewFly(session, key, from),
    clearPreview: () => clearFlyPreview(session),
    holdPreview: () => holdFlyPreview(session),
    close: (restoreFocus = false) => closeFly(session, restoreFocus),
    pin: (moduleKey) => pinFly(session, moduleKey),
    unpin: (restoreFocus = false) => unpinFly(session, restoreFocus),
  };
}

/**
 * Session state for the navigation fly: pin, hover/focus open, and push of main.
 * Lives apart from `shell-frame.tsx` so its growth is not hidden behind that file's readability baseline.
 */
export function useFlyPin(options: UseFlyPinOptions): UseFlyPinResult {
  const {
    flyEnabled,
    flyPin,
    navPinned,
    preview,
    autoFold,
    narrow,
    currentModuleKey,
    onConfigChange,
  } = options;
  const [flyModule, setFlyModule] = useState<string>();
  const [byPointer, setByPointer] = useState(false);
  const flyOpener = useRef<HTMLElement | null>(null);
  const flyRegion = useRef<HTMLDivElement>(null);
  const { clear: clearTimers, openTimer, closeTimer } = useFlyTimers();

  usePinnedFlyOpen({ navPinned, flyModule, currentModuleKey, setFlyModule });
  useOutsideFlyClose({
    flyModule,
    navPinned,
    flyRegion,
    flyOpener,
    clearTimers,
    setFlyModule,
    setByPointer,
  });

  const flyPushes = Boolean(flyPin && navPinned && !autoFold && !narrow && !preview);

  const clearFlyOnNavigate = useCallback(() => {
    if (!navPinned) {
      clearTimers();
      setByPointer(false);
      setFlyModule(undefined);
    }
  }, [navPinned, clearTimers]);

  if (!flyEnabled) {
    return { fly: undefined, flyRegion, flyPushes: false, clearFlyOnNavigate };
  }

  const session: FlySession = {
    flyModule,
    setFlyModule,
    byPointer,
    setByPointer,
    flyOpener,
    clearTimers,
    openTimer,
    closeTimer,
    flyPin,
    navPinned,
    preview,
    currentModuleKey,
    onConfigChange,
  };

  return {
    fly: buildNavFly(session, flyPushes),
    flyRegion,
    flyPushes,
    clearFlyOnNavigate,
  };
}

/** Default fly width when the row chrome does not set one. */
export function flyWidthFromChrome(rowChrome: NavLayoutChrome | undefined): number {
  return rowChrome?.flyWidth ?? shellMetrics.flyWidth;
}
