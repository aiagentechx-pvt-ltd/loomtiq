import { Flex, Radio, theme } from 'antd';
import { createContext, useContext, useId, type ReactElement, type ReactNode } from 'react';
import type { MessageKey } from '../../../i18n/en';
import { useMessages } from '../../../provider/use-ui';
import {
  chromeColourIds,
  chromeSet,
  type ChromeColour,
  type Density,
} from '../../../theme/palette';
import { type LayoutConfig, type PresetKey } from '../config';
import { availablePresets } from '../available-presets';
import { useLayoutDraft, useSchemeOf } from '../layout-provider';
import { isAvailable, navLayouts, type NavLayout } from '../nav-layouts';
import { navParts } from '../parts';

const tileSize = { width: 56, height: 34 } as const;
const availableRows = navLayouts.filter((row) => isAvailable(row, navParts));

/** A small drawing of a layout row: one block for each region the row has. */
function NavTileDrawing({ row, side }: { row: NavLayout; side: LayoutConfig['navSide'] }) {
  const { token } = theme.useToken();
  const { regions } = row;
  const band = 8;
  const rail = 8;
  const strip = 4;
  const startsLeft = side === 'start';
  const block = (style: React.CSSProperties, key: string, accent = false) => (
    <span
      key={key}
      style={{
        position: 'absolute',
        borderRadius: token.borderRadiusXS,
        background: accent ? token.colorPrimary : token.colorTextQuaternary,
        ...style,
      }}
    />
  );
  const top = band + 1;
  const stripBottom = regions.strip ? strip + 1 : 0;
  const railEdge = startsLeft ? { left: 0 } : { right: 0 };
  const sideEdge = startsLeft
    ? { left: regions.rail ? rail + 1 : 0 }
    : { right: regions.rail ? rail + 1 : 0 };
  const sideWidth = regions.side ? 14 : 0;
  const bodyStart = (regions.rail ? rail + 1 : 0) + (regions.side ? sideWidth + 1 : 0);
  const body = startsLeft ? { left: bodyStart } : { right: bodyStart };
  return (
    <span
      aria-hidden="true"
      style={{
        position: 'relative',
        display: 'block',
        flex: 'none',
        width: tileSize.width,
        height: tileSize.height,
        borderRadius: token.borderRadiusSM,
        border: `1px solid ${token.colorBorder}`,
        background: token.colorBgContainer,
        overflow: 'hidden',
      }}
    >
      {block({ top: 0, left: 0, right: 0, height: band }, 'band', true)}
      {regions.top && block({ top: 3, left: 4, width: 14, height: 2 }, 'top')}
      {regions.strip && block({ top, left: 0, right: 0, height: strip }, 'strip')}
      {regions.rail && block({ top, bottom: 0, width: rail, ...railEdge }, 'rail')}
      {regions.side &&
        block({ top: top + stripBottom, bottom: 0, width: sideWidth, ...sideEdge }, 'side')}
      {regions.fly &&
        block(
          { top: top + 3, left: 12, width: 18, height: 10, background: token.colorBorder },
          'fly',
        )}
      {regions.title &&
        block({ top: top + stripBottom + 3, height: 3, width: 16, left: 6 }, 'title')}
      {block({ top: top + stripBottom + 12, bottom: 4, right: 4, ...body }, 'work')}
    </span>
  );
}

const SectionContext = createContext<string | undefined>(undefined);

function Section({ title, id, children }: { title: ReactNode; id?: string; children: ReactNode }) {
  const { token } = theme.useToken();
  const ownId = useId();
  const headingId = id ?? ownId;
  return (
    <SectionContext.Provider value={headingId}>
      <Flex component="section" vertical gap={token.sizeSM} aria-labelledby={headingId}>
        <h2 id={headingId} style={{ margin: 0, fontSize: token.fontSize, fontWeight: 600 }}>
          {title}
        </h2>
        {children}
      </Flex>
    </SectionContext.Provider>
  );
}

/** The ids that name a group (its section heading, then its own label) and describe it (the reason it is off). */
function useGroupIds() {
  const sectionId = useContext(SectionContext);
  const labelId = useId();
  const hintId = useId();
  const name = useId();
  return { labelId, hintId, name, labelledBy: [sectionId, labelId].filter(Boolean).join(' ') };
}

function Hint({ id, children }: { id: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <span id={id} style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>
      {children}
    </span>
  );
}

/** A labelled group of choices where the arrow keys move the choice. */
function Choice<T extends string>({
  label,
  value,
  onChange,
  disabled,
  unavailable,
  options,
}: {
  label: string;
  value: T;
  onChange(value: T): void;
  disabled?: boolean;
  /** Why the group is off. Shown while it is. */
  unavailable?: string;
  options: readonly { value: T; label: string }[];
}) {
  const { token } = theme.useToken();
  const ids = useGroupIds();
  return (
    <Flex vertical gap={token.sizeXXS}>
      <span id={ids.labelId} style={{ color: token.colorTextSecondary }}>
        {label}
      </span>
      <Radio.Group
        aria-labelledby={ids.labelledBy}
        aria-describedby={disabled && unavailable ? ids.hintId : undefined}
        name={ids.name}
        value={value}
        disabled={disabled}
        optionType="button"
        onChange={(event) => onChange(event.target.value as T)}
        options={options.map((option) => ({ value: option.value, label: option.label }))}
      />
      {disabled && unavailable && <Hint id={ids.hintId}>{unavailable}</Hint>}
    </Flex>
  );
}

export const colourNameKeys: Record<ChromeColour, MessageKey> = {
  ink: 'shell.layout.colour.ink',
  teal: 'shell.layout.colour.teal',
  cloud: 'shell.layout.colour.cloud',
  mist: 'shell.layout.colour.mist',
  deep: 'shell.layout.colour.deep',
  bright: 'shell.layout.colour.bright',
  'dark-teal': 'shell.layout.colour.dark-teal',
  graphite: 'shell.layout.colour.graphite',
  stone: 'shell.layout.colour.stone',
};

function Swatches({
  label,
  value,
  scheme,
  disabled,
  unavailable,
  onChange,
}: {
  label: string;
  value: ChromeColour;
  /** The scheme the swatches draw in, after System is resolved. */
  scheme: 'light' | 'dark';
  disabled?: boolean;
  unavailable?: string;
  onChange(value: ChromeColour): void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const ids = useGroupIds();
  return (
    <Flex vertical gap={token.sizeXXS}>
      <Flex justify="space-between" gap={token.sizeXS}>
        <span id={ids.labelId} style={{ color: token.colorTextSecondary }}>
          {label}
        </span>
        <span>{t(colourNameKeys[value])}</span>
      </Flex>
      <Radio.Group
        aria-labelledby={ids.labelledBy}
        aria-describedby={disabled && unavailable ? ids.hintId : undefined}
        name={ids.name}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as ChromeColour)}
      >
        <Flex wrap gap={token.sizeXS}>
          {chromeColourIds.map((id) => {
            const chosen = id === value;
            const set = chromeSet(id, scheme);
            return (
              <Radio.Button
                key={id}
                value={id}
                aria-label={t(colourNameKeys[id])}
                className="lq-choice-tile"
                style={{
                  width: token.controlHeight,
                  height: token.controlHeight,
                  padding: 0,
                  borderRadius: token.borderRadius,
                  // antd overlaps the borders of neighbouring buttons; these are separate choices.
                  marginInlineEnd: 0,
                  // A group that is off still shows its fill, so the swatch itself fades.
                  opacity: disabled ? token.opacityLoading : undefined,
                  // An edge every swatch has, so a swatch the colour of the panel still shows.
                  border: `${chosen ? token.lineWidthFocus : token.lineWidth}px solid ${
                    chosen ? token.colorText : token.colorBorder
                  }`,
                  background: set.bg,
                  color: set.text,
                }}
              >
                {chosen && (
                  <svg
                    data-swatch-tick
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    width={token.fontSize}
                    height={token.fontSize}
                    style={{ display: 'block', margin: 'auto' }}
                  >
                    <path
                      d="M3 8.5l3.2 3L13 4.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </Radio.Button>
            );
          })}
        </Flex>
      </Radio.Group>
      {disabled && unavailable && <Hint id={ids.hintId}>{unavailable}</Hint>}
    </Flex>
  );
}

/** The densities a person may pick for themselves. Floor is for a screen that opts in. */
const userDensities: readonly Density[] = ['compact', 'comfortable', 'spacious'];

export interface LayoutControlsProps {
  /** The densities to offer. A screen that allows floor density adds it here. */
  densities?: readonly Density[];
}

/** The column of controls that edits the layout draft. */
export function LayoutControls({ densities = userDensities }: LayoutControlsProps): ReactElement {
  const t = useMessages();
  const { token } = theme.useToken();
  const { draft, preset, set, choose } = useLayoutDraft();
  const scheme = useSchemeOf(draft.theme);
  const row = navLayouts.find((entry) => entry.id === draft.nav);
  const hasRail = Boolean(row?.regions.rail);
  const hasTree = row?.regions.side === 'side-tree';
  const presetsHeading = useId();
  const presetsName = useId();
  const navHeading = useId();
  const navName = useId();
  const tabsHeading = useId();
  const tabsName = useId();

  return (
    <Flex vertical gap={token.sizeLG}>
      <Section title={t('shell.layout.group.presets')} id={presetsHeading}>
        <Radio.Group
          aria-labelledby={presetsHeading}
          name={presetsName}
          value={preset}
          optionType="button"
          onChange={(event) => choose(event.target.value as PresetKey)}
          options={availablePresets.map((entry) => ({
            value: entry.key,
            label: t(entry.nameKey),
          }))}
        />
      </Section>

      <Section title={t('shell.layout.group.navigation')} id={navHeading}>
        <Radio.Group
          aria-labelledby={navHeading}
          name={navName}
          value={draft.nav}
          onChange={(event) => set({ nav: event.target.value as LayoutConfig['nav'] })}
        >
          <Flex wrap gap={token.sizeXS}>
            {availableRows.map((entry) => {
              const chosen = entry.id === draft.nav;
              return (
                <Radio.Button
                  key={entry.id}
                  value={entry.id}
                  className="lq-choice-tile"
                  style={{
                    height: 'auto',
                    lineHeight: token.lineHeight,
                    padding: token.paddingXS,
                    // A separate rounded choice, not half of a segmented control.
                    borderRadius: token.borderRadius,
                    marginInlineEnd: 0,
                    border: `${chosen ? token.lineWidthFocus : token.lineWidth}px solid ${
                      chosen ? token.colorPrimary : token.colorBorder
                    }`,
                  }}
                >
                  <Flex vertical align="center" gap={token.sizeXXS}>
                    <NavTileDrawing row={entry} side={draft.navSide} />
                    <span>{t(entry.nameKey)}</span>
                  </Flex>
                </Radio.Button>
              );
            })}
          </Flex>
        </Radio.Group>
      </Section>

      <Section title={t('shell.layout.group.tabs')} id={tabsHeading}>
        <Radio.Group
          aria-labelledby={tabsHeading}
          name={tabsName}
          value={draft.tabs ? 'on' : 'off'}
          optionType="button"
          onChange={(event) => set({ tabs: event.target.value === 'on' })}
          options={[
            { value: 'on', label: t('shell.layout.tabs.on') },
            { value: 'off', label: t('shell.layout.tabs.off') },
          ]}
        />
      </Section>

      <Section title={t('shell.layout.group.rail')}>
        <Choice
          label={t('shell.layout.group.railShow')}
          value={draft.rail}
          disabled={!hasRail}
          unavailable={t('shell.layout.rail.unavailable')}
          onChange={(rail) => set({ rail })}
          options={[
            { value: 'labels', label: t('shell.layout.rail.labels') },
            { value: 'icons', label: t('shell.layout.rail.icons') },
            { value: 'hidden', label: t('shell.layout.rail.hidden') },
          ]}
        />
        <Choice
          label={t('shell.layout.group.side')}
          value={draft.navSide}
          onChange={(navSide) => set({ navSide })}
          options={[
            { value: 'start', label: t('shell.layout.side.start') },
            { value: 'end', label: t('shell.layout.side.end') },
          ]}
        />
      </Section>

      <Section title={t('shell.layout.group.colours')}>
        <Swatches
          label={t('shell.layout.group.topColour')}
          value={draft.topColour}
          scheme={scheme}
          onChange={(topColour) => set({ topColour })}
        />
        <Swatches
          label={t('shell.layout.group.railColour')}
          value={draft.railColour}
          scheme={scheme}
          disabled={!hasRail && !hasTree}
          unavailable={t('shell.layout.railColour.unavailable')}
          onChange={(railColour) => set({ railColour })}
        />
      </Section>

      <Section title={t('shell.layout.group.display')}>
        <Choice
          label={t('shell.layout.group.theme')}
          value={draft.theme}
          onChange={(scheme) => set({ theme: scheme })}
          options={[
            { value: 'light', label: t('shell.layout.theme.light') },
            { value: 'dark', label: t('shell.layout.theme.dark') },
            { value: 'system', label: t('shell.layout.theme.system') },
          ]}
        />
        <Choice
          label={t('shell.layout.group.density')}
          value={draft.density}
          onChange={(density) => set({ density })}
          options={densities.map((value) => ({
            value,
            label: t(`shell.layout.density.${value}`),
          }))}
        />
      </Section>
    </Flex>
  );
}
