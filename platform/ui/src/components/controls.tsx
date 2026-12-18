import {
  Button as AntButton,
  Checkbox as AntCheckbox,
  Input as AntInput,
  Segmented as AntSegmented,
  Select as AntSelect,
  Tabs as AntTabs,
  Tag as AntTag,
  theme,
} from 'antd';
import { useId, type ReactNode } from 'react';
import { useUiKit } from '../provider/use-ui';
import { IconCheckSmall, IconGrid } from '../shell/glyphs';
import { IconPencil, IconRows } from '../shell/glyphs-kit';
import { loomtiqTheme, type ToneName } from '../theme/palette';
import { tonalButtonFills } from '../theme/palette-fills';
import { busyButton } from './busy';
import { StatusShapeMark, type StatusShape } from './chips';
import { antButtonType, buttonLookStyle } from './button-look';
import { useServerSearch } from './server-search';

// Bare controls for places a labelled field does not fit. The props stay narrow so screens never
// depend on Ant Design's API.

export interface ButtonProps {
  children: ReactNode;
  primary?: boolean;
  /**
   * A lighter button than the default outline, for a low-weight action inside a control or a list.
   * `tonal` is a soft-filled secondary action; `primary` wins over `kind`.
   */
  kind?: 'text' | 'link' | 'tonal';
  disabled?: boolean;
  /** A glyph before the label. */
  icon?: 'edit';
  /** A destructive action: outlined in the danger colour, or filled when `primary`. */
  danger?: boolean;
  /** The 28px button for an action inside a list row. */
  size?: 'small';
  /** Marks the current item in a list of buttons. */
  'aria-current'?: 'page' | boolean;
  /** A fuller name when the visible text needs context, such as which row a button acts on. It must contain the visible text. */
  'aria-label'?: string;
  /** The id of a line that says more, such as why the button is turned off. */
  'aria-describedby'?: string;
  /** Its request is running: the button shows a spinner and ignores clicks. */
  busy?: boolean;
  onClick?: () => void;
}

export function Button({
  children,
  primary,
  kind,
  disabled,
  icon,
  danger,
  size,
  'aria-current': ariaCurrent,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  busy = false,
  onClick,
}: ButtonProps) {
  const { colorScheme } = useUiKit();
  const { token } = theme.useToken();
  const tonal = kind === 'tonal' && !primary;
  return (
    <AntButton
      type={antButtonType(primary, kind)}
      color={tonal ? 'primary' : undefined}
      variant={tonal ? 'filled' : undefined}
      danger={danger}
      size={size}
      style={buttonLookStyle({
        primary,
        danger,
        disabled,
        tonal,
        colors: {
          negative: loomtiqTheme[colorScheme].negative,
          primaryText: token.colorPrimaryText,
          tonalHover: tonalButtonFills[colorScheme].hover,
          tonalPressed: tonalButtonFills[colorScheme].pressed,
        },
      })}
      disabled={disabled}
      icon={icon === 'edit' ? <IconPencil /> : undefined}
      aria-current={ariaCurrent}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      {...busyButton(busy)}
      onClick={onClick}
    >
      {children}
    </AntButton>
  );
}

export interface CheckboxProps {
  children?: ReactNode;
  /** Names a box that has no visible text beside it, such as a cell in a matrix. */
  'aria-label'?: string;
  /** The id of a line that names what is wrong, such as an inline cell error. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  checked: boolean;
  disabled?: boolean;
  onChange?: (checked: boolean) => void;
}

export function Checkbox({
  children,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  checked,
  disabled,
  onChange,
}: CheckboxProps) {
  return (
    <AntCheckbox
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange?.(event.target.checked)}
    >
      {children}
    </AntCheckbox>
  );
}

export interface InputProps {
  'aria-label': string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  value?: string;
  disabled?: boolean;
  status?: '' | 'error';
  onChange?: (value: string) => void;
}

export function Input({
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  value,
  disabled,
  status,
  onChange,
}: InputProps) {
  return (
    <AntInput
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      status={status}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange?.(event.target.value)}
    />
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  'aria-label': string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  id?: string;
  value?: T;
  options: readonly SelectOption<T>[];
  disabled?: boolean;
  status?: '' | 'error';
  /** `filled` in filter bars and toolbars, outlined everywhere else. */
  variant?: 'outlined' | 'filled';
  /** Type to narrow a long list of options by their label. */
  searchable?: boolean;
  /** Server search: the options are the server's answer, not narrowed by the kit. Once per typing pause. */
  onSearch?: (text: string) => void;
  /** More options exist: the list ends with a "Load more" row. */
  hasMore?: boolean;
  onLoadMore?: () => void;
  loading?: boolean;
  onChange?: (value: T) => void;
}

export function Select<T extends string>({
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  id: idProp,
  value,
  options,
  disabled,
  status,
  variant,
  searchable,
  onSearch,
  hasMore,
  onLoadMore,
  loading,
  onChange,
}: SelectProps<T>) {
  const serverSearch = useServerSearch({ value, options, onSearch, hasMore, onLoadMore });
  // Its own id: antd falls back to one shared id in tests, which breaks other labels on the page.
  const generatedId = useId();
  const id = idProp ?? generatedId;
  return (
    <AntSelect<string>
      id={id}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      status={status}
      value={value}
      options={[...options]}
      disabled={disabled}
      variant={variant}
      loading={loading}
      showSearch={searchable ? { optionFilterProp: 'label' } : undefined}
      {...serverSearch?.props}
      style={{ width: '100%' }}
      onChange={(next) => {
        if (serverSearch?.takeLoadMore(next)) return;
        const chosen = options.find((option) => option.value === next);
        if (chosen) onChange?.(chosen.value);
      }}
    />
  );
}

export interface TabItem {
  key: string;
  label: string;
}

export interface TabsProps {
  'aria-label': string;
  items: readonly TabItem[];
  active: string;
  onChange: (key: string) => void;
}

/** Tab strip only. The caller renders the panel for the active key. */
export function Tabs({ 'aria-label': ariaLabel, items, active, onChange }: TabsProps) {
  return (
    <AntTabs
      aria-label={ariaLabel}
      activeKey={active}
      items={items.map((item) => ({ key: item.key, label: item.label }))}
      onChange={onChange}
    />
  );
}

export type ChipTone = 'success' | 'warning' | 'error' | 'info' | 'primary' | 'neutral';

const CHIP_COLOR = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'processing',
  primary: 'default',
  neutral: 'default',
} as const satisfies Record<ChipTone, string>;

/** The dot's category tone for each status tone, as the C3 canvas draws it. */
const CHIP_DOT = {
  success: 'teal',
  warning: 'amber',
  error: 'rose',
  info: 'blue',
  primary: 'cyan',
  neutral: null,
} as const satisfies Record<ChipTone, ToneName | null>;

/**
 * A record's code (an employee, branch or cost centre code) as plain text in tabular
 * figures. It takes its colour from where it sits, so it is never a chip or an accent.
 */
export function Code({ children }: { children: string }) {
  return <span className="lq-code">{children}</span>;
}

export interface StatusChipProps {
  tone: ChipTone;
  children: ReactNode;
  /** A leading dot in the tone's category colour, or in the tone named (Sent back is orange on the warning fill). */
  dot?: boolean | ToneName;
  /** A check before the word, for a state that is settled, such as Active. Instead of a dot. */
  icon?: 'check';
  /** A shape before the word as a second cue next to colour. It replaces `dot`. The word stays. */
  shape?: StatusShape;
}

/**
 * A status as a word on its tone's pale fill. The tone groups. The word decides, so
 * the chip always carries text.
 */
export function StatusChip({ tone, children, dot = false, icon, shape }: StatusChipProps) {
  const { token } = theme.useToken();
  // From context, not `--lq-tone-*`: a chip in a drawer or popover is portalled outside the provider.
  const tones = loomtiqTheme[useUiKit().colorScheme].tones;
  const dotTone = typeof dot === 'string' ? dot : dot ? CHIP_DOT[tone] : null;
  const primary =
    tone === 'primary' ? { background: token.colorPrimaryBg, color: token.colorPrimaryText } : {};
  return (
    <AntTag
      color={CHIP_COLOR[tone]}
      variant="filled"
      style={{
        ...primary,
        ...(dot || icon || shape ? { display: 'inline-flex', alignItems: 'center', gap: 6 } : {}),
      }}
    >
      {icon === 'check' ? <IconCheckSmall /> : null}
      {shape ? <StatusShapeMark shape={shape} /> : null}
      {dot && !shape ? (
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            flex: 'none',
            background: dotTone ? tones[dotTone].base : token.colorTextSecondary,
          }}
        />
      ) : null}
      {children}
    </AntTag>
  );
}

export interface ViewToggleItem<K extends string> {
  key: K;
  label: string;
  /** A kit glyph before the label: rows for a table, a grid for cards. */
  icon?: 'rows' | 'cards';
}

const VIEW_ICONS = { rows: <IconRows />, cards: <IconGrid /> } as const;

export interface ViewToggleProps<K extends string> {
  'aria-label': string;
  items: readonly ViewToggleItem<K>[];
  value: K;
  onChange: (key: K) => void;
}

/** Two or three ways to show the same thing, such as Table and Cards. One is always chosen. */
export function ViewToggle<K extends string>({
  'aria-label': ariaLabel,
  items,
  value,
  onChange,
}: ViewToggleProps<K>) {
  return (
    <AntSegmented<K>
      aria-label={ariaLabel}
      className="lq-view-toggle"
      value={value}
      options={items.map((item) => ({
        value: item.key,
        label: item.label,
        icon: item.icon ? VIEW_ICONS[item.icon] : undefined,
      }))}
      onChange={onChange}
    />
  );
}

export interface ChipTabItem<K extends string> {
  key: K;
  label: string;
  /** Shown after the label; the tab's accessible name then reads "Requests 3". */
  count?: number;
}

export interface ChipTabsProps<K extends string> {
  'aria-label': string;
  items: readonly ChipTabItem<K>[];
  active: K;
  onChange: (key: K) => void;
  /** The id of the panel the tabs control. */
  controls?: string;
  /**
   * Each tab's id is `${id}-${key}`, so the panel can name itself after the chosen tab with
   * `aria-labelledby`. Without it the ids are generated.
   */
  id?: string;
}

/**
 * A small row of chips that switch what a card shows, such as a queue's kinds or a period. A
 * tablist: one tab in the Tab order, the arrow keys, Home and End move between them.
 */
function chipTabTarget(key: string, index: number, last: number): number | undefined {
  const keys: Record<string, number> = {
    ArrowRight: index + 1,
    ArrowLeft: index - 1,
    Home: 0,
    End: last,
  };
  return keys[key];
}

export function ChipTabs<K extends string>({
  'aria-label': ariaLabel,
  items,
  active,
  onChange,
  controls,
  id,
}: ChipTabsProps<K>) {
  const generated = useId();
  const base = id ?? generated;
  function move(from: number, to: number, list: HTMLElement | null) {
    const index = (to + items.length) % items.length;
    const next = items[index];
    if (!next || index === from) {
      return;
    }
    onChange(next.key);
    list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  }
  return (
    <div role="tablist" aria-label={ariaLabel} className="lq-chip-tabs">
      {items.map((item, index) => {
        const selected = item.key === active;
        return (
          <button
            key={item.key}
            id={`${base}-${item.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={controls}
            tabIndex={selected ? 0 : -1}
            className="lq-chip-tab"
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => {
              const to = chipTabTarget(event.key, index, items.length - 1);
              if (to !== undefined) {
                event.preventDefault();
                move(index, to, event.currentTarget.parentElement);
              }
            }}
          >
            {item.label}
            {item.count === undefined ? null : (
              <>
                {' '}
                <span className="lq-chip-tab-count">{item.count}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
