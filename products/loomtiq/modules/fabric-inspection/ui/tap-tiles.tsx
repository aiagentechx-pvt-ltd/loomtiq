import { useId, type CSSProperties } from 'react';

interface TapTile {
  key: string;
  title: string;
  /** A short line under the title, such as the size a severity covers. */
  hint?: string;
  disabled?: boolean;
}

interface TapTilesProps {
  'aria-label': string;
  items: readonly TapTile[];
  /** The key of the chosen tile, or an empty text when none is. */
  value: string;
  /** Tiles in a row; the grid keeps this width even when fewer tiles are offered. */
  columns: number;
  onChange: (key: string) => void;
  /** A last tile that opens more choices; it is a button, not one of the choices. */
  more?: { label: string; onClick: () => void };
}

const TILE_GAP = 10;
const TILE_RADIUS = 14;
const TITLE_HEIGHT = 56;
const HINTED_HEIGHT = 84;
const HINTED_TITLE_SIZE = 28;
const HINT_SIZE = 14;

const tileStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '0 14px',
  font: 'inherit',
  fontWeight: 'var(--lq-font-weight-figure)',
  textAlign: 'center',
  cursor: 'pointer',
  border: '2px solid var(--lq-control-border)',
  borderRadius: TILE_RADIUS,
  background: 'var(--lq-surface)',
  color: 'var(--lq-text)',
};

const chosenStyle: CSSProperties = {
  background: 'var(--lq-primary)',
  borderColor: 'var(--lq-primary)',
  color: 'var(--lq-canvas)',
};

const disabledStyle: CSSProperties = {
  color: 'var(--lq-disabled)',
  cursor: 'not-allowed',
};

interface TileButtonProps {
  item: TapTile;
  isChosen: boolean;
  onPick: () => void;
}

function TileButton({ item, isChosen, onPick }: TileButtonProps) {
  const titleId = useId();
  const hintId = useId();
  const hasHint = item.hint !== undefined;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isChosen}
      aria-labelledby={titleId}
      aria-describedby={hasHint ? hintId : undefined}
      disabled={item.disabled}
      onClick={onPick}
      style={{
        ...tileStyle,
        minHeight: hasHint ? HINTED_HEIGHT : TITLE_HEIGHT,
        fontSize: hasHint ? HINTED_TITLE_SIZE : undefined,
        ...(isChosen ? chosenStyle : {}),
        ...(item.disabled ? disabledStyle : {}),
      }}
    >
      <span id={titleId}>{item.title}</span>
      {hasHint ? (
        <span
          id={hintId}
          style={{
            fontSize: HINT_SIZE,
            fontWeight: 'var(--lq-font-weight-emphasis)',
            color: isChosen ? 'inherit' : 'var(--lq-text-secondary)',
          }}
        >
          {item.hint}
        </span>
      ) : null}
    </button>
  );
}

/** Big, bold, centred tiles in a grid, one chosen and filled: the tablet's form of a radio group. */
export function TapTiles({
  'aria-label': ariaLabel,
  items,
  value,
  columns,
  onChange,
  more,
}: TapTilesProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))`,
        gap: TILE_GAP,
      }}
    >
      {items.map((item) => (
        <TileButton
          key={item.key}
          item={item}
          isChosen={item.key === value}
          onPick={() => onChange(item.key)}
        />
      ))}
      {more === undefined ? null : (
        <button
          type="button"
          onClick={more.onClick}
          style={{ ...tileStyle, minHeight: TITLE_HEIGHT }}
        >
          {more.label}
        </button>
      )}
    </div>
  );
}
