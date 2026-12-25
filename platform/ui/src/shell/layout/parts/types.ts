import type { ComponentType, RefObject } from 'react';
import type { ChromeColour, LayoutConfig } from '../config';
import type { DerivedNav } from '../nav-model';
import type { HelpMenu } from '../../help-menu';
import type { NavLayoutChrome, NavPartId } from '../nav-layouts';

/** How long before a hover or focus opens the fly, and before leaving closes it. */
export const FLY_HOVER_DELAY_MS = 200;

/** The floating layer of a row with a `fly` region: which module it shows, and how to open it. */
export interface NavFly {
  /** The module the layer shows, or undefined while it is closed. */
  module: string | undefined;
  /** Whether the open panel is kept open (pinned). */
  pinned: boolean;
  /** Whether the open panel pushes the page instead of covering it. */
  pushes: boolean;
  /** Opens the layer on a module, or closes / unpins it when that module is already shown. */
  toggle(moduleKey: string, opener: HTMLElement | null): void;
  /** Opens a hover or focus preview after a short delay. No-op while pinned. */
  preview(moduleKey: string, opener: HTMLElement | null): void;
  /** Clears a hover or focus preview after a short delay. No-op while pinned. */
  clearPreview(): void;
  /** Cancels a pending preview close (pointer moved onto the fly panel). */
  holdPreview(): void;
  /** Closes an unpinned layer. With `restoreFocus`, focus goes back to the control that opened it. */
  close(restoreFocus?: boolean): void;
  /** Keeps the open (or given) module's panel open. */
  pin(moduleKey?: string): void;
  /** Releases the pin and closes the panel. */
  unpin(restoreFocus?: boolean): void;
  /**
   * The pointer opened the layer as a preview: focus stays where the person is working.
   * A click converts to keyboard mode (`false`) and then the panel takes focus.
   */
  byPointer: boolean;
  /** The frame is a still picture: draw the layer open and move no focus. */
  still: boolean;
}

/** What the buttons at the foot of the rail show and do. */
export interface RailFootActions {
  dark: boolean;
  onToggleTheme(): void;
  floorView: boolean;
  onToggleFloorView(): void;
  /** The helpdesk entries of a person who has them. Without them Help opens the shortcuts. */
  help?: HelpMenu;
  onShortcuts(): void;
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
  /** Adds "More" at the end of the rail, which opens the All modules launcher. Focus returns to `opener`. */
  onMore?: (opener: HTMLElement) => void;
  /** Given only when the row has a floating layer: picking a module opens it instead of navigating. */
  fly?: NavFly;
  /** Row chrome from the layout table (ADR-0018 §5). */
  chrome?: NavLayoutChrome;
  /** The view and help buttons at the foot of the rail. */
  foot?: RailFootActions;
  /** Given to the menu button part. */
  menu?: NavMenuButton;
}

export type NavPartRegistry = Partial<Record<NavPartId, ComponentType<NavPartProps>>>;
