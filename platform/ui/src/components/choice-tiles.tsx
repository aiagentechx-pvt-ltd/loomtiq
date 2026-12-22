import { useId, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Glyph, type GlyphName } from './glyph';

export type ChoiceTileSize = 'compact' | 'large' | 'rows';

export interface ChoiceTileItem<K extends string> {
  key: K;
  title: string;
  description?: string;
  /** A second line under the title and description, in the secondary colour: why the tile cannot be chosen. */
  note?: string;
  icon?: GlyphName;
  disabled?: boolean;
}

interface ChoiceTilesBase<K extends string> {
  'aria-label': string;
  items: readonly ChoiceTileItem<K>[];
  size?: ChoiceTileSize;
}

export interface ChoiceTilesSingleProps<K extends string> extends ChoiceTilesBase<K> {
  multiple?: false;
  /** Null while nothing is chosen. */
  value: K | null;
  onChange: (key: K) => void;
}

export interface ChoiceTilesMultipleProps<K extends string> extends ChoiceTilesBase<K> {
  multiple: true;
  value: readonly K[];
  onChange: (keys: readonly K[]) => void;
}

export type ChoiceTilesProps<K extends string> =
  ChoiceTilesSingleProps<K> | ChoiceTilesMultipleProps<K>;

/** `rows` lays the tiles out as one full-width row each, with a radio dot above the words. */
const sizeClasses = {
  compact: '',
  large: ' lq-choice-tiles-large',
  rows: ' lq-choice-tiles-rows',
} as const satisfies Record<ChoiceTileSize, string>;

function moveTarget(key: string): number | undefined {
  const step: Record<string, number> = {
    ArrowDown: 1,
    ArrowUp: -1,
    ArrowRight: 1,
    ArrowLeft: -1,
  };
  return step[key];
}

function nextEnabledIndex<K extends string>(
  items: readonly ChoiceTileItem<K>[],
  from: number,
  step: number,
): number {
  for (let offset = 1; offset <= items.length; offset += 1) {
    const index = (from + step * offset + items.length * 16) % items.length;
    if (!items[index]?.disabled) {
      return index;
    }
  }
  return from;
}

function initialRosterFocusSingle<K extends string>(
  items: readonly ChoiceTileItem<K>[],
  value: K | null,
): K | undefined {
  const current = items.find((item) => item.key === value && !item.disabled);
  return current?.key ?? items.find((item) => !item.disabled)?.key;
}

function initialRosterFocusMultiple<K extends string>(
  items: readonly ChoiceTileItem<K>[],
  value: readonly K[],
): K | undefined {
  const selected = value.find((key) => items.some((item) => item.key === key && !item.disabled));
  return selected ?? items.find((item) => !item.disabled)?.key;
}

function moveTileFocus<K extends string>(options: {
  items: readonly ChoiceTileItem<K>[];
  from: number;
  step: number;
  list: HTMLElement;
  select: boolean;
  pick: (key: K) => void;
  onRosterFocus: (key: K) => void;
}): void {
  const { items, from, step, list, select, pick, onRosterFocus } = options;
  const index = nextEnabledIndex(items, from, step);
  const next = items[index];
  if (!next || next.disabled || index === from) {
    return;
  }
  if (select) {
    pick(next.key);
  } else {
    onRosterFocus(next.key);
  }
  list.querySelectorAll<HTMLButtonElement>('[data-choice-tile]')[index]?.focus();
}

function handleChoiceTilesKeyDown<K extends string>(
  event: KeyboardEvent<HTMLDivElement>,
  context: {
    items: readonly ChoiceTileItem<K>[];
    multiple: boolean;
    pick: (key: K) => void;
    onRosterFocus: (key: K) => void;
  },
): void {
  const { items, multiple, pick, onRosterFocus } = context;
  const step = moveTarget(event.key);
  if (step === undefined) {
    return;
  }
  const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-choice-tile]');
  const focused = event.currentTarget.querySelector<HTMLButtonElement>('[data-choice-tile]:focus');
  const index = focused
    ? Array.from(buttons).indexOf(focused)
    : items.findIndex((item) => !item.disabled);
  if (index < 0) {
    return;
  }
  event.preventDefault();
  moveTileFocus({
    items,
    from: index,
    step,
    list: event.currentTarget,
    select: !multiple,
    pick,
    onRosterFocus,
  });
}

function activateChoiceTile<K extends string>(
  item: ChoiceTileItem<K>,
  onRosterFocus: (key: K) => void,
  onPick: (key: K) => void,
): void {
  if (item.disabled) {
    return;
  }
  onRosterFocus(item.key);
  onPick(item.key);
}

/** The title, then the sentence and the note when the tile has them. */
function ChoiceTileWords<K extends string>({
  item,
  ids,
}: {
  item: ChoiceTileItem<K>;
  ids: { titleId: string; descriptionId: string; noteId: string };
}): ReactElement {
  return (
    <>
      <span id={ids.titleId} className="lq-choice-tile-title">
        {item.title}
      </span>
      {item.description ? (
        <span id={ids.descriptionId} className="lq-choice-tile-description">
          {item.description}
        </span>
      ) : null}
      {item.note ? (
        <span id={ids.noteId} className="lq-choice-tile-note">
          {item.note}
        </span>
      ) : null}
    </>
  );
}

function ChoiceTileButton<K extends string>({
  item,
  multiple,
  name,
  selected,
  tabIndex,
  onPick,
  onRosterFocus,
}: {
  item: ChoiceTileItem<K>;
  multiple: boolean;
  name: string;
  selected: boolean;
  tabIndex: number;
  onPick: (key: K) => void;
  onRosterFocus: (key: K) => void;
}): ReactElement {
  const titleId = useId();
  const descriptionId = useId();
  const noteId = useId();
  const describedBy = [item.description ? descriptionId : null, item.note ? noteId : null]
    .filter((id) => id !== null)
    .join(' ');
  const activate = () => activateChoiceTile(item, onRosterFocus, onPick);

  return (
    <span className="lq-choice-tile">
      <button
        type="button"
        data-choice-tile
        name={multiple ? undefined : name}
        role={multiple ? undefined : 'radio'}
        aria-checked={multiple ? undefined : selected}
        aria-pressed={multiple ? selected : undefined}
        aria-labelledby={titleId}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        disabled={item.disabled}
        tabIndex={tabIndex}
        className="lq-choice-tile-body"
        onClick={activate}
        onKeyDown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') {
            return;
          }
          event.preventDefault();
          activate();
        }}
      >
        {item.icon ? (
          <span className="lq-choice-tile-icon" aria-hidden="true">
            <Glyph name={item.icon} />
          </span>
        ) : null}
        <ChoiceTileWords item={item} ids={{ titleId, descriptionId, noteId }} />
      </button>
    </span>
  );
}

type ChoiceTilesViewProps<K extends string> =
  | {
      multiple: false;
      ariaLabel: string;
      items: readonly ChoiceTileItem<K>[];
      size: ChoiceTileSize;
      value: K | null;
      onChange: (key: K) => void;
    }
  | {
      multiple: true;
      ariaLabel: string;
      items: readonly ChoiceTileItem<K>[];
      size: ChoiceTileSize;
      value: readonly K[];
      onChange: (keys: readonly K[]) => void;
    };

function ChoiceTilesView<K extends string>(props: ChoiceTilesViewProps<K>): ReactElement {
  const { multiple, ariaLabel, items, size } = props;
  const name = useId();
  const initialRosterFocus = multiple
    ? initialRosterFocusMultiple(items, props.value)
    : initialRosterFocusSingle(items, props.value);
  const [rosterFocusKey, setRosterFocusKey] = useState<K | undefined>(initialRosterFocus);

  function pick(key: K): void {
    setRosterFocusKey(key);
    if (multiple) {
      const chosen = props.value;
      const next = chosen.includes(key)
        ? chosen.filter((entry) => entry !== key)
        : [...chosen, key];
      props.onChange(next);
      return;
    }
    props.onChange(key);
  }

  return (
    <div
      role={multiple ? 'group' : 'radiogroup'}
      aria-label={ariaLabel}
      className={`lq-choice-tiles${sizeClasses[size]}`}
      onKeyDown={(event) =>
        handleChoiceTilesKeyDown(event, {
          items,
          multiple,
          pick,
          onRosterFocus: setRosterFocusKey,
        })
      }
    >
      {items.map((item) => {
        const selected = multiple ? props.value.includes(item.key) : props.value === item.key;
        return (
          <ChoiceTileButton
            key={item.key}
            item={item}
            multiple={multiple}
            name={name}
            selected={selected}
            tabIndex={item.key === rosterFocusKey ? 0 : -1}
            onPick={pick}
            onRosterFocus={setRosterFocusKey}
          />
        );
      })}
    </div>
  );
}

/**
 * A row of choice tiles: one pick in a radio group, or several as toggles. Arrow keys move focus
 * between tiles and skip those that are turned off; Space and Enter choose.
 */
export function ChoiceTiles<K extends string>(props: ChoiceTilesProps<K>): ReactElement {
  const { 'aria-label': ariaLabel, items, size = 'compact' } = props;
  if (props.multiple) {
    return (
      <ChoiceTilesView
        multiple
        ariaLabel={ariaLabel}
        items={items}
        size={size}
        value={props.value}
        onChange={props.onChange}
      />
    );
  }
  return (
    <ChoiceTilesView
      multiple={false}
      ariaLabel={ariaLabel}
      items={items}
      size={size}
      value={props.value}
      onChange={props.onChange}
    />
  );
}
