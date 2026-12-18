import { IconChevronRight, IconLogOut, IconPassword } from '../shell/glyphs';
import {
  IconBan,
  IconHistory,
  IconKey,
  IconMapPin,
  IconMegaphone,
  IconMonitor,
  IconShield,
  IconTrayCheck,
  IconUserPlus,
  IconUserX,
  IconWallet,
} from '../shell/glyphs-kit';

// The shell's line glyphs a screen may draw, by name, so screens never import the glyph file.
const GLYPHS = {
  ban: IconBan,
  'chevron-right': IconChevronRight,
  history: IconHistory,
  key: IconKey,
  lock: IconPassword,
  'log-out': IconLogOut,
  'map-pin': IconMapPin,
  megaphone: IconMegaphone,
  monitor: IconMonitor,
  shield: IconShield,
  'tray-check': IconTrayCheck,
  'user-plus': IconUserPlus,
  'user-x': IconUserX,
  wallet: IconWallet,
} as const;

export type GlyphName = keyof typeof GLYPHS;

/** A line glyph in `currentColor`. It is decorative: the text beside it carries the meaning. */
export function Glyph({ name }: { name: GlyphName }) {
  const Drawn = GLYPHS[name];
  return <Drawn />;
}
