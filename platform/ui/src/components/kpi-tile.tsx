import { theme } from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import { Glyph, type GlyphName } from './glyph';
import type { MessageKey } from '../i18n/en';
import { useMessages, useUiKit } from '../provider/use-ui';
import { loomtiqTheme, type ToneName } from '../theme/palette';

const TILE_MIN_WIDTH = 170;
const TILE_GAP = 12;
const TILE_PADDING = 14;
const DOT_SIZE = 6;
const KPI_VALUE_FONT_SIZE = 24;
const ICON_WELL_SIZE = 32;

const METRIC_KEY = {
  used: 'form.metric.used',
  done: 'form.metric.done',
} as const;

const DELTA_DIRECTION_KEY = {
  up: 'form.kpi.deltaUp',
  down: 'form.kpi.deltaDown',
} as const;

interface KpiMeter {
  percent: number;
  measure: 'used' | 'done';
  limit?: number;
}

type KpiDeltaTone = 'positive' | 'negative';

interface KpiDelta {
  direction: 'up' | 'down';
  /** Already formatted by the caller. */
  text: string;
  tone: KpiDeltaTone;
}

interface KpiTileContent {
  label: string;
  /** Already formatted by the caller. */
  value: string;
  /** After the value, in the secondary text colour. */
  suffix?: string;
  /** Draws the value in the error text colour. */
  valueTone?: 'negative';
  /** One short line below the value or meter. */
  detail?: string;
  /** Draws the detail line in the success or error text colour; the words must say what the line means, the colour only reinforces them. */
  detailTone?: KpiDeltaTone;
  /** A dot beside the label in the tone's category colour. */
  tone?: ToneName;
  /** How much of the whole is used or done, as a bar under the figure. */
  meter?: KpiMeter;
  delta?: KpiDelta;
  /** A glyph in a soft well beside the label. */
  icon?: GlyphName;
}

/** A tile opens something by a link or by a handler, never both. */
type KpiTileTarget = { href?: string; onOpen?: never } | { href?: never; onOpen?: () => void };

type KpiTileProps = KpiTileContent & KpiTileTarget;

function deltaColor(token: ReturnType<typeof theme.useToken>['token'], tone: KpiDeltaTone) {
  return tone === 'positive' ? token.colorSuccessText : token.colorErrorText;
}

function KpiTileDetail({ detail, detailTone }: { detail: string; detailTone?: KpiDeltaTone }) {
  const { token } = theme.useToken();
  if (detailTone === undefined) {
    return (
      <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>{detail}</span>
    );
  }
  return (
    <span
      style={{
        fontSize: token.fontSizeSM,
        fontWeight: 'var(--lq-font-weight-emphasis)',
        color: deltaColor(token, detailTone),
      }}
    >
      {detail}
    </span>
  );
}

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

function KpiTileDelta({ delta }: { delta: KpiDelta }) {
  const t = useMessages();
  const { token } = theme.useToken();
  const directionKey: MessageKey = DELTA_DIRECTION_KEY[delta.direction];
  return (
    <span
      style={{
        fontSize: token.fontSizeSM,
        fontWeight: 'var(--lq-font-weight-emphasis)',
        color: deltaColor(token, delta.tone),
      }}
    >
      <span aria-hidden="true">{delta.direction === 'up' ? '▲' : '▼'}</span>
      <span className="lq-sr-only">{t(directionKey)}</span> {delta.text}
    </span>
  );
}

function KpiTileLabel({ label, tone, icon }: Pick<KpiTileContent, 'label' | 'tone' | 'icon'>) {
  const { token } = theme.useToken();
  // From context, not `--lq-tone-*`, as `StatusChip` does.
  const tones = loomtiqTheme[useUiKit().colorScheme].tones;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: icon ? 8 : 6,
        fontSize: token.fontSizeSM,
        fontWeight: 'var(--lq-font-weight-emphasis)',
        color: token.colorTextSecondary,
      }}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="lq-kpi-well"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: ICON_WELL_SIZE,
            height: ICON_WELL_SIZE,
            flex: 'none',
            borderRadius: token.borderRadius,
            background: token.colorPrimaryBg,
            color: token.colorPrimaryText,
          }}
        >
          <Glyph name={icon} />
        </span>
      ) : null}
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
  );
}

function KpiTileFigure({
  value,
  suffix,
  valueTone,
}: Pick<KpiTileContent, 'value' | 'suffix' | 'valueTone'>) {
  const { token } = theme.useToken();
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'baseline',
        flexWrap: 'wrap',
        gap: 6,
        fontSize: KPI_VALUE_FONT_SIZE,
        fontVariantNumeric: 'tabular-nums',
        color: valueTone === 'negative' ? token.colorErrorText : token.colorText,
      }}
    >
      <span style={{ fontWeight: 'var(--lq-font-weight-figure)' }}>{value}</span>
      {suffix ? (
        <span
          style={{
            fontSize: token.fontSize,
            fontWeight: 'var(--lq-font-weight-emphasis)',
            color: token.colorTextSecondary,
          }}
        >
          {suffix}
        </span>
      ) : null}
    </span>
  );
}

function KpiTileText({
  label,
  value,
  suffix,
  valueTone,
  detail,
  detailTone,
  tone,
  meter,
  delta,
  icon,
}: KpiTileContent) {
  return (
    <>
      <KpiTileLabel label={label} tone={tone} icon={icon} />
      <KpiTileFigure value={value} suffix={suffix} valueTone={valueTone} />
      {meter ? <KpiTileMeter {...meter} /> : null}
      {delta ? <KpiTileDelta delta={delta} /> : null}
      {detail ? <KpiTileDetail detail={detail} detailTone={detailTone} /> : null}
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
