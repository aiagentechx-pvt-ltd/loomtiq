import type { ComponentType, ReactNode } from 'react';
import { shellMetrics } from '../theme/shell-metrics';

export {
  IconBoxTile,
  IconLock,
  IconLogOut,
  IconMonitorTile,
  IconPassword,
  IconPin,
  IconUser,
  IconWarehouse,
} from './glyphs-kit';

/** A 24-unit line glyph drawn at `size` (the shell's lucide-style set: stroke 1.75, round caps). */
function glyph(paths: ReactNode, size: number = shellMetrics.glyphSize, strokeWidth = 1.75) {
  return function Glyph() {
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flex: 'none', display: 'block' }}
      >
        {paths}
      </svg>
    );
  };
}

export const IconGrid = glyph(
  <>
    <rect width="7" height="7" x="3" y="3" rx="1" />
    <rect width="7" height="7" x="14" y="3" rx="1" />
    <rect width="7" height="7" x="14" y="14" rx="1" />
    <rect width="7" height="7" x="3" y="14" rx="1" />
  </>,
);

export const IconSearch = glyph(
  <>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </>,
  16,
);

export const IconChevronDown = glyph(<path d="m6 9 6 6 6-6" />, 12, 2);

export const IconChevronLeft = glyph(<path d="m15 18-6-6 6-6" />, 16, 2);

export const IconChevronRight = glyph(<path d="m9 18 6-6-6-6" />, 16, 2);

/** Three dots in a row: a row's menu of further actions. */
export const IconMore = glyph(
  <>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </>,
  16,
  2,
);

/** Sliders: choose which columns show. */
export const IconColumns = glyph(
  <>
    <path d="M10 5H3" />
    <path d="M12 19H3" />
    <path d="M14 3v4" />
    <path d="M16 17v4" />
    <path d="M21 12h-9" />
    <path d="M21 19h-5" />
    <path d="M21 5h-7" />
    <path d="M8 10v4" />
    <path d="M8 12H3" />
  </>,
  16,
);

export const IconPlus = glyph(
  <>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </>,
  shellMetrics.glyphSize,
  2,
);

export const IconCheck = glyph(<path d="M20 6 9 17l-5-5" />, shellMetrics.glyphSize, 2);

/** 16 px glyphs for buttons and rows, the same family as the 18 px shell glyphs. */
export const IconPlusSmall = glyph(
  <>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </>,
  16,
  2,
);

export const IconCheckSmall = glyph(<path d="M20 6 9 17l-5-5" />, 16, 2);

export const IconX = glyph(
  <>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </>,
  16,
  2,
);

/** The dismiss mark inside a 32 px chip. */
export const IconXSmall = glyph(
  <>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </>,
  14,
  2,
);

/** Three sliders: Customise on My Home. The two-knob sliders are the Administration module. */
export const IconCustomise = glyph(
  <path d="M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4" />,
  16,
  2,
);

export const IconRotateCcw = glyph(
  <>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </>,
  16,
  2,
);

/** "Did not load": an unplugged cable. */
export const IconUnplug = glyph(
  <>
    <path d="m19 5 3-3" />
    <path d="m2 22 3-3" />
    <path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" />
    <path d="M7.5 13.5 10 11" />
    <path d="M10.5 16.5 13 14" />
    <path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" />
  </>,
  20,
);

/** A screen in a list of recent things: a window with a side panel. */
export const IconScreen = glyph(
  <>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M3 9h18" />
    <path d="M9 21V9" />
  </>,
  16,
);

/** A period of the financial year (lucide calendar). */
export const IconCalendar = glyph(
  <>
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
  </>,
  16,
);

/** A record in a list of recent things: a page with lines. */
export const IconRecord = glyph(
  <>
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    <path d="M10 9H8" />
    <path d="M16 13H8" />
    <path d="M16 17H8" />
  </>,
  16,
);

export const IconBellLine = glyph(
  <>
    <path d="M10.268 21a2 2 0 0 0 3.464 0" />
    <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
  </>,
);

export const IconHelpdesk = glyph(
  <>
    <path d="M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z" />
    <path d="M21 16v2a4 4 0 0 1-4 4h-5" />
  </>,
  14,
);

export const IconHelp = glyph(
  <>
    <circle cx="12" cy="12" r="10" />
    <path d="M9 9.5a3 2.5 0 016 0c0 2-2 2-3 3.5" />
    <path d="M12 17h.01" />
  </>,
  14,
);

/** The loomtiq ring mark: a ring in the text colour round a gold dot (the chrome marker). */
export function BrandMark() {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 22 22"
      style={{ flex: 'none', display: 'block' }}
    >
      <circle cx="11" cy="11" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="11" cy="11" r="3.4" style={{ fill: 'var(--lq-chrome-marker)' }} />
    </svg>
  );
}

const IconHome = glyph(
  <>
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </>,
);

const IconCart = glyph(
  <>
    <path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" />
    <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" />
    <circle cx="18" cy="20" r="2" />
    <circle cx="8" cy="20" r="2" />
  </>,
);

const IconBox = glyph(
  <>
    <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
    <path d="M12 22V12" />
    <polyline points="3.29 7 12 12 20.71 7" />
    <path d="m7.5 4.27 9 5.15" />
  </>,
);

const IconFactory = glyph(
  <>
    <path d="M12 16h.01" />
    <path d="M16 16h.01" />
    <path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" />
    <path d="M8 16h.01" />
  </>,
);

const IconTag = glyph(
  <>
    <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
    <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
  </>,
);

const IconLandmark = glyph(
  <>
    <path d="M10 18v-7" />
    <path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z" />
    <path d="M14 18v-7" />
    <path d="M18 18v-7" />
    <path d="M3 22h18" />
    <path d="M6 18v-7" />
  </>,
);

const IconTruck = glyph(
  <>
    <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
    <path d="M15 18H9" />
    <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
    <circle cx="17" cy="18" r="2" />
    <circle cx="7" cy="18" r="2" />
  </>,
);

const IconDatabase = glyph(
  <>
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M3 5v14a9 3 0 0 0 18 0V5" />
    <path d="M3 12a9 3 0 0 0 18 0" />
  </>,
);

const IconShieldCheck = glyph(
  <>
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="m9 12 2 2 4-4" />
  </>,
);

const IconUsers = glyph(
  <>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </>,
);

const IconChart = glyph(
  <>
    <path d="M3 3v16a2 2 0 0 0 2 2h16" />
    <path d="M18 17V9" />
    <path d="M13 17V5" />
    <path d="M8 17v-3" />
  </>,
);

const IconSliders = glyph(
  <>
    <path d="M20 7h-9" />
    <path d="M14 17H5" />
    <circle cx="17" cy="17" r="3" />
    <circle cx="7" cy="7" r="3" />
  </>,
);

/** Module rail icons by `NavGroup.iconKey`; a module without one shows a monogram. */
export const moduleIcons: Readonly<Record<string, ComponentType>> = {
  home: IconHome,
  purchasing: IconCart,
  inventory: IconBox,
  production: IconFactory,
  sales: IconTag,
  finance: IconLandmark,
  assembly: IconFactory,
  packing: IconFactory,
  processing: IconFactory,
  logistics: IconTruck,
  'master-data': IconDatabase,
  quality: IconShieldCheck,
  workforce: IconUsers,
  reporting: IconChart,
  administration: IconSliders,
  more: IconGrid,
};
