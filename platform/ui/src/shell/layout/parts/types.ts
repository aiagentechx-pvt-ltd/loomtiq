import type { ComponentType, RefObject } from 'react';
import type { ChromeColour, LayoutConfig } from '../config';
import type { DerivedNav } from '../nav-model';

/** The floating layer of a row with a `fly` region: which module it shows, and how to open it. */
export interface NavFly {
  /** The module the layer shows, or undefined while it is closed. */
  module: string | undefined;
  toggle(moduleKey: string, opener: HTMLElement | null): void;
  close(restoreFocus?: boolean): void;
  /**
   */
  byPointer: boolean;
  /** The frame is a still picture: draw the layer open and move no focus. */
  still: boolean;
}

/** The header button that opens the navigation drawer. */
export interface NavMenuButton {
  open: boolean;
  opener: RefObject<HTMLButtonElement | null>;
  onOpen(): void;
}

export interface NavPartProps {
  nav: DerivedNav;
  selectedKey?: string;
  onPick(key: string | undefined): void;
  side: LayoutConfig['navSide'];
  rail: 'labels' | 'icons';
  colour: ChromeColour;
  collapsed: boolean;
  /** The copy inside the navigation drawer, which keeps the drawer's own surface. */
  inDrawer?: boolean;
  /** The modules the rail shows, besides fixed ones (My Home). All of them when not given. */
  railKeys?: readonly string[];
  /** Adds "More" at the end of the rail, which opens the All modules launcher. */
  onMore?: () => void;
  /** Given only when the row has a floating layer: picking a module opens it instead of navigating. */
  fly?: NavFly;
  /** Given to the menu button part. */
  menu?: NavMenuButton;
}

export type NavPartRegistry = Partial<Record<NavPartId, ComponentType<NavPartProps>>>;
