import type { CSSProperties, ReactNode } from 'react';

/** The drawings from the design canvas's "State illustrations" board. */
export type StateArtKind =
  | 'did-not-load'
  | 'connection-lost'
  | 'no-access'
  | 'first-time'
  | 'nothing-yet'
  | 'no-match'
  | 'all-done';

const line: CSSProperties = {
  fill: 'none',
  stroke: 'var(--lq-control-border)',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};
const paper: CSSProperties = { ...line, fill: 'var(--lq-surface)' };
const faint: CSSProperties = { ...line, opacity: 0.55 };
const fill = (colour: string): CSSProperties => ({ fill: colour });
const mark = (colour: string, width: number): CSSProperties => ({
  fill: 'none',
  stroke: colour,
  strokeWidth: width,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});

const blob = 'M24 50c0-20 14-36 36-36s40 12 40 32-16 36-38 36S24 70 24 50z';

/** Each drawing on the 120 by 96 grid. `ring` is the colour behind the drawing, which the badge's edge cuts into. */
const drawings: Record<StateArtKind, (ring: string) => ReactNode> = {
  'did-not-load': () => (
    <>
      <path d={blob} style={fill('var(--lq-tone-orange-soft)')} />
      <path d="M10 62c14 0 12-14 26-14" style={line} />
      <rect x="36" y="38" width="18" height="20" rx="4" style={paper} />
      <path d="M54 43h7M54 53h7" style={line} />
      <rect x="72" y="36" width="20" height="24" rx="5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="79" cy="43" r="1.75" style={fill('var(--lq-canvas)')} />
      <circle cx="79" cy="53" r="1.75" style={fill('var(--lq-canvas)')} />
      <path d="M92 48c14 0 8 16 20 16" style={line} />
      <path d="M66 26v6M60 30l3 4M72 30l-3 4M66 64v6" style={mark('var(--lq-tone-amber)', 2)} />
      <circle cx="24" cy="30" r="2.5" style={fill('var(--lq-tone-cyan)')} />
    </>
  ),
  'connection-lost': (ring) => (
    <>
      <path d={blob} style={fill('var(--lq-tone-orange-soft)')} />
      <path
        d="M42 70a15 15 0 0 1-1.5-29.9 21 21 0 0 1 40.5 3.4A13.5 13.5 0 0 1 80 70z"
        style={paper}
      />
      <circle
        cx="86"
        cy="66"
        r="13"
        style={{ fill: 'var(--lq-tone-orange)', stroke: ring, strokeWidth: 3 }}
      />
      <path d="M81.5 61.5l9 9M90.5 61.5l-9 9" style={mark('var(--lq-canvas)', 2.25)} />
      <path d="M50 56h6M62 56h4" style={faint} />
      <circle cx="24" cy="34" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="100" cy="30" r="2" style={fill('var(--lq-tone-cyan)')} />
    </>
  ),
  'no-access': (ring) => (
    <>
      <path d={blob} style={fill('var(--lq-tone-cyan-soft)')} />
      <rect x="30" y="16" width="48" height="60" rx="6" style={paper} />
      <path d="M40 30h28M40 41h16M40 52h24M40 63h10" style={faint} />
      <path d="M71 56v-7a9 9 0 0 1 18 0v7" style={mark('var(--lq-tone-cyan)', 3.5)} />
      <rect
        x="64"
        y="55"
        width="32"
        height="25"
        rx="6"
        style={{ fill: 'var(--lq-tone-cyan)', stroke: ring, strokeWidth: 3 }}
      />
      <circle cx="80" cy="65" r="3" style={fill('var(--lq-canvas)')} />
      <path d="M80 66v6" style={mark('var(--lq-canvas)', 2.25)} />
      <circle cx="22" cy="62" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="98" cy="26" r="2" style={fill('var(--lq-tone-blue)')} />
    </>
  ),
  /** A board with one tile placed: a screen or a space that has nothing in it yet. */
  'first-time': (ring) => (
    <>
      <path d={blob} style={fill('var(--lq-tone-blue-soft)')} />
      <rect x="26" y="16" width="62" height="58" rx="6" style={paper} />
      <rect x="34" y="24" width="21" height="18" rx="3" style={{ ...faint, strokeDasharray: '3 3' }} />
      <rect x="59" y="24" width="21" height="18" rx="3" style={{ ...faint, strokeDasharray: '3 3' }} />
      <rect x="34" y="47" width="21" height="18" rx="3" style={{ ...faint, strokeDasharray: '3 3' }} />
      <rect
        x="64"
        y="52"
        width="28"
        height="24"
        rx="5"
        style={{ fill: 'var(--lq-tone-blue)', stroke: ring, strokeWidth: 3 }}
      />
      <path d="M78 58v12M72 64h12" style={mark('var(--lq-canvas)', 2.25)} />
      <circle cx="18" cy="34" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="102" cy="24" r="2" style={fill('var(--lq-tone-cyan)')} />
    </>
  ),
  /** An empty tray with a plus: a list that has no rows yet. */
  'nothing-yet': (ring) => (
    <>
      <path d={blob} style={fill('var(--lq-tone-cyan-soft)')} />
      <path
        d="M30 52l9-20a4 4 0 0 1 3.6-2.4h34.8a4 4 0 0 1 3.6 2.4l9 20v20a4 4 0 0 1-4 4h-52a4 4 0 0 1-4-4z"
        style={paper}
      />
      <path d="M30 52h17a13 13 0 0 0 26 0h17" style={line} />
      <circle
        cx="88"
        cy="30"
        r="13"
        style={{ fill: 'var(--lq-tone-cyan)', stroke: ring, strokeWidth: 3 }}
      />
      <path d="M88 24v12M82 30h12" style={mark('var(--lq-canvas)', 2.25)} />
      <circle cx="26" cy="28" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="100" cy="62" r="2" style={fill('var(--lq-tone-blue)')} />
    </>
  ),
  /** A page under a magnifier: rows exist, but none match the search or filters. */
  'no-match': () => (
    <>
      <path d={blob} style={fill('var(--lq-tone-blue-soft)')} />
      <rect x="26" y="20" width="52" height="56" rx="6" style={paper} />
      <path d="M36 34h32M36 45h20M36 56h28" style={faint} />
      <circle
        cx="76"
        cy="54"
        r="16"
        style={{ fill: 'var(--lq-surface)', stroke: 'var(--lq-tone-blue)', strokeWidth: 3.5 }}
      />
      <path d="M88 66l11 11" style={mark('var(--lq-tone-blue)', 5)} />
      <path d="M70 54h12" style={{ ...mark('var(--lq-tone-blue)', 2.5), opacity: 0.6 }} />
      <circle cx="96" cy="26" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="20" cy="70" r="2" style={fill('var(--lq-tone-cyan)')} />
    </>
  ),
  /** An empty tray with a tick: a queue with nothing waiting. */
  'all-done': (ring) => (
    <>
      <path d={blob} style={fill('var(--lq-tone-teal-soft)')} />
      <path
        d="M30 52l9-20a4 4 0 0 1 3.6-2.4h34.8a4 4 0 0 1 3.6 2.4l9 20v20a4 4 0 0 1-4 4h-52a4 4 0 0 1-4-4z"
        style={paper}
      />
      <path d="M30 52h17a13 13 0 0 0 26 0h17" style={line} />
      <circle
        cx="88"
        cy="30"
        r="13"
        style={{ fill: 'var(--lq-tone-teal)', stroke: ring, strokeWidth: 3 }}
      />
      <path d="M82 30.5l4 4 8-8.5" style={mark('var(--lq-canvas)', 2.25)} />
      <circle cx="24" cy="30" r="2.5" style={fill('var(--lq-tone-amber)')} />
      <circle cx="38" cy="18" r="2" style={fill('var(--lq-tone-cyan)')} />
      <circle cx="104" cy="56" r="2" style={fill('var(--lq-tone-orange)')} />
      <path d="M56 18l2 5M66 14v5" style={mark('var(--lq-tone-teal)', 2)} />
    </>
  ),
};

const sizes = { block: [120, 96], page: [200, 160] } as const;

/**
 * A state drawing: 120 by 96 in a block, 200 by 160 on a full page. Decoration only; the title beside it
 * carries the meaning. Colours come from the theme's variables, so it follows light and dark.
 */
export function StateArt({
  kind,
  size = 'block',
}: {
  kind: StateArtKind;
  size?: 'block' | 'page';
}) {
  const [width, height] = sizes[size];
  const ring = size === 'page' ? 'var(--lq-canvas)' : 'var(--lq-surface)';
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      viewBox="0 0 120 96"
      style={{ flex: 'none', display: 'block' }}
    >
      {drawings[kind](ring)}
    </svg>
  );
}
