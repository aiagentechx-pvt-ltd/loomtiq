import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { MessageKey } from '../../i18n/en';
import type { LayoutConfig } from './config';

export interface ShellSlots {
  pageChrome: LayoutConfig['pageChrome'];
  header: HTMLElement | null;
  footer: HTMLElement | null;
  /**
   * The current page's side panel content is portalled here. The frame moves this one element
   * between the panel and the bottom sheet, so the content never remounts.
   */
  asideBody: HTMLElement;
  /** The page whose side panel shows: the last one to claim it. */
  asideOwner?: string;
  asideTitleKey?: MessageKey;
  /** A page has claimed the panel and the layout has it open. */
  asideOpen: boolean;
  setAsideOpen(next: boolean): void;
  /** Closes the panel and puts focus back on the page's toggle. */
  closeAside(): void;
  claimAside(id: string, titleKey: MessageKey): void;
  releaseAside(id: string): void;
  toggle: RefObject<HTMLButtonElement | null>;
  /**
   * Set when the panel is asked to open while closed, so an overlay panel takes focus on that
   * open only, not when a page mounts with the panel already open.
   */
  focusOnOpen: RefObject<boolean>;
}

const SlotsContext = createContext<ShellSlots | null>(null);

export interface ShellSlotsProviderProps {
  pageChrome: LayoutConfig['pageChrome'];
  header: HTMLElement | null;
  footer: HTMLElement | null;
  asideOpen: boolean;
  onAsideOpenChange(next: boolean): void;
  children: ReactNode;
}

/** The shell's slots for page chrome and the side panel. `ShellFrame` provides it. */
export function ShellSlotsProvider({
  pageChrome,
  header,
  footer,
  asideOpen,
  onAsideOpenChange,
  children,
}: ShellSlotsProviderProps) {
  const [asideBody] = useState(() => {
    const element = document.createElement('div');
    element.className = 'lq-frame-panel-content';
    return element;
  });
  const [claims, setClaims] = useState<{ id: string; titleKey: MessageKey }[]>([]);
  const toggle = useRef<HTMLButtonElement | null>(null);
  const refocus = useRef(false);
  const focusOnOpen = useRef(false);
  const owner = claims.at(-1);
  const open = owner !== undefined && asideOpen;
  const openNow = useRef(open);

  const claimAside = useCallback((id: string, titleKey: MessageKey) => {
    setClaims((current) => [...current.filter((claim) => claim.id !== id), { id, titleKey }]);
  }, []);
  const releaseAside = useCallback((id: string) => {
    setClaims((current) => current.filter((claim) => claim.id !== id));
  }, []);
  const setAsideOpen = useCallback(
    (next: boolean) => {
      if (next && !openNow.current) {
        focusOnOpen.current = true;
      }
      onAsideOpenChange(next);
    },
    [onAsideOpenChange],
  );
  const closeAside = useCallback(() => {
    // Only a real close returns focus, so a stray close cannot take focus on a later one.
    if (openNow.current) {
      refocus.current = true;
    }
    onAsideOpenChange(false);
  }, [onAsideOpenChange]);

  // After the close commits, so a closing sheet's focus lock has let go.
  useEffect(() => {
    openNow.current = open;
    if (!open && refocus.current) {
      refocus.current = false;
      toggle.current?.focus();
    }
  }, [open]);

  const value = useMemo<ShellSlots>(
    () => ({
      pageChrome,
      header,
      footer,
      asideBody,
      asideOwner: owner?.id,
      asideTitleKey: owner?.titleKey,
      asideOpen: open,
      setAsideOpen,
      closeAside,
      claimAside,
      releaseAside,
      toggle,
      focusOnOpen,
    }),
    [
      pageChrome,
      header,
      footer,
      asideBody,
      owner,
      open,
      setAsideOpen,
      closeAside,
      claimAside,
      releaseAside,
    ],
  );
  return <SlotsContext.Provider value={value}>{children}</SlotsContext.Provider>;
}

/** The shell's slots, or null outside `ShellFrame`. */
export function useShellSlots(): ShellSlots | null {
  return useContext(SlotsContext);
}

export interface AsideApi {
  /** A mounted page has declared a side panel. */
  enabled: boolean;
  open: boolean;
  setOpen(next: boolean): void;
}

const noAside: AsideApi = { enabled: false, open: false, setOpen: () => undefined };

/** The side panel's state, for pages. Outside the shell there is no panel. */
export function useAside(): AsideApi {
  const slots = useShellSlots();
  if (!slots) {
    return noAside;
  }
  return {
    enabled: slots.asideOwner !== undefined,
    open: slots.asideOpen,
    setOpen: slots.setAsideOpen,
  };
}

/**
 * Renders page chrome into the shell's header or footer slot when the layout puts it there,
 * otherwise in place.
 */
export function PageChromePortal({
  slot,
  children,
}: {
  slot: 'header' | 'footer';
  children: ReactNode;
}) {
  const slots = useShellSlots();
  if (!slots || slots.pageChrome === 'page') {
    return <>{children}</>;
  }
  const target = slots[slot];
  return target ? createPortal(children, target) : null;
}

/** Claims the side panel while mounted, and portals the content in while this page owns it. */
export function useAsideClaim(titleKey: MessageKey | undefined, id: string): boolean {
  const slots = useShellSlots();
  const claim = slots?.claimAside;
  const release = slots?.releaseAside;
  useEffect(() => {
    if (!claim || !release || !titleKey) {
      return undefined;
    }
    claim(id, titleKey);
    return () => release(id);
  }, [claim, release, id, titleKey]);
  return slots?.asideOwner === id;
}
