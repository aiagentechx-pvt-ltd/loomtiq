import { theme } from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import { useMessages, useUiKit } from '../provider/use-ui';
import { loomtiqTheme, type ToneName } from '../theme/palette';

const TILE_MIN_WIDTH = 170;
const TILE_GAP = 12;
const TILE_PADDING = 14;
const DOT_SIZE = 6;

const METRIC_KEY = {
  used: 'form.metric.used',
  done: 'form.metric.done',
} as const;

interface KpiMeter {
  percent: number;
  measure: 'used' | 'done';
  limit?: number;
}

interface KpiTileContent {
  label: string;
  /** Already formatted by the caller. */
  value: string;
  /** One short line below the value. */
  detail?: string;
  /** A dot beside the label in the tone's category colour. */
  tone?: ToneName;
  /** How much of the whole is used or done, as a bar under the figure. */
  meter?: KpiMeter;
}

/** A tile opens something by a link or by a handler, never both. */
type KpiTileTarget = { href?: string; onOpen?: never } | { href?: never; onOpen?: () => void };

type KpiTileProps = KpiTileContent & KpiTileTarget;

function KpiTileMeter({ percent, measure, limit }: KpiMeter) {
  const t = useMessages();
  if (!Number.isFinite(percent)) {
    return null;
  }
  const displayPercent = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <span
      className="lq-meter"
      role="img"
      aria-label={t(METRIC_KEY[measure], { percent: displayPercent })}
      data-full={limit !== undefined && percent >= limit ? true : undefined}
      style={{ width: '100%' }}
    >
      <span style={{ width: `${displayPercent}%` }} />
    </span>
  );
}

function KpiTileText({ label, value, detail, tone, meter }: KpiTileContent) {
  const { token } = theme.useToken();
  // From context, not `--lq-tone-*`, as `StatusChip` does.
  const tones = loomtiqTheme[useUiKit().colorScheme].tones;
  return (
    <>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontSize: token.fontSizeSM,
          fontWeight: token.fontWeightStrong,
          color: token.colorTextSecondary,
        }}
      >
        {tone ? (
          <span
            aria-hidden="true"
            style={{
              width: DOT_SIZE,
              height: DOT_SIZE,
              borderRadius: '50%',
              flex: 'none',
              background: tones[tone].base,
            }}
          />
        ) : null}
        {label}
      </span>
      <span
        style={{
          fontSize: token.fontSizeHeading3,
          fontWeight: token.fontWeightStrong,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </span>
      {meter ? <KpiTileMeter {...meter} /> : null}
      {detail ? (
        <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
          {detail}
        </span>
      ) : null}
    </>
  );
}

/**
 * A label, a large value and an optional line below. With `href` or `onOpen` the whole tile is
 * one link or one button, named by its text; without either it is plain text and not focusable.
 */
export function KpiTile({ href, onOpen, ...content }: KpiTileProps) {
  const { token } = theme.useToken();
  const tileStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 4,
    padding: TILE_PADDING,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    background: token.colorBgContainer,
    color: token.colorText,
    font: 'inherit',
    textAlign: 'left',
    textDecoration: 'none',
  };
  const text = <KpiTileText {...content} />;
  if (href !== undefined) {
    return (
      <a href={href} style={tileStyle}>
        {text}
      </a>
    );
  }
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} style={{ ...tileStyle, cursor: 'pointer' }}>
        {text}
      </button>
    );
  }
  return <div style={tileStyle}>{text}</div>;
}

/** Lays tiles out in as many columns as fit. */
export function KpiTiles({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: TILE_GAP,
        gridTemplateColumns: `repeat(auto-fit, minmax(${TILE_MIN_WIDTH}px, 1fr))`,
      }}
    >
      {children}
    </div>
  );
}
