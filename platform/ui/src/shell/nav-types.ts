import type { MessageKey } from '../i18n/en';

export interface NavLink {
  key: string;
  labelKey: MessageKey;
  /** A count the rail and fly-out show as a solid badge, read as “{count} waiting”. */
  count?: number;
}

/** A module's area. Its screens show in the screen list when it is selected in the module bar. */
export interface NavSection {
  key: string;
  labelKey: MessageKey;
  links: NavLink[];
}

export interface NavGroup {
  key: string;
  labelKey: MessageKey;
  flag?: string;
  links: NavLink[];
  /** When present, the module's screens come from its sections and `links` is not shown. */
  sections?: NavSection[];
  /** A key into `moduleIcons`; without a drawn icon the rail shows a monogram. */
  iconKey?: string;
  /** Sits at the foot of the module rail, apart from the other modules. */
  pinned?: boolean;
  /** The All modules launcher's group. Standard when not set. */
  category?: 'standard' | 'operations';
  /** Always on the rail and never offered for pinning, as My Home is. */
  fixed?: boolean;
}
