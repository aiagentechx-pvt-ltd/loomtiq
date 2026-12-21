import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { theme } from 'antd';
import type { GlobalToken } from 'antd/es/theme/interface';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../../../i18n/en';
import { contrastRatio } from '../../../theme/contrast';
import { extraTokens } from '../../../theme/extra';
import { chromeColourIds, chromeSet, type Density } from '../../../theme/palette';
import { buildTheme } from '../../../theme/themes';
import { availablePresets } from '../available-presets';
import type { LayoutConfig, LayoutPatch } from '../config';
import { LayoutProvider, useLayoutDraft } from '../layout-provider';
import { isAvailable, navLayouts } from '../nav-layouts';
import { navParts } from '../parts';
import { LayoutControls } from './layout-controls';

function memoryStorage() {
  const map = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key);
      map.set(key, value);
    },
  };
}

// The controls were tested from the rail-and-screen-list frame: the default until ADR-0015.
const classicPatch: LayoutPatch = { nav: 'A', tabs: false, topColour: 'ink', railColour: 'ink' };

function setup(initialLayout?: LayoutPatch, densities?: readonly Density[]) {
  const storage = memoryStorage();
  const ref: { api?: ReturnType<typeof useLayoutDraft> } = {};
  function Probe() {
    ref.api = useLayoutDraft();
    return null;
  }
  render(
    <LayoutProvider storage={storage} initialLayout={{ ...classicPatch, ...initialLayout }}>
      <LayoutControls densities={densities} />
      <Probe />
    </LayoutProvider>,
  );
  const api = () => {
    if (!ref.api) {
      throw new Error('no draft api');
    }
    return ref.api;
  };
  // No pause between key presses: each pause is a timer a loaded machine can stretch, and the
  // keyboard tests press Tab dozens of times.
  return { api, draft: () => api().draft, storage, user: userEvent.setup({ delay: null }) };
}

// The first render of the kit is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  setup();
  cleanup();
});

afterEach(cleanup);

// The radio input is visually hidden by antd and takes no pointer events, so a person clicks its label.
const pick = (user: ReturnType<typeof userEvent.setup>, radio: HTMLElement) =>
  user.click(radio.closest('label') as HTMLElement);

const group = (name: string) => within(screen.getByRole('radiogroup', { name }));
const groupNames = {
  presets: en['shell.layout.group.presets'],
  navigation: en['shell.layout.group.navigation'],
  tabs: en['shell.layout.group.tabs'],
  show: `${en['shell.layout.group.rail']} ${en['shell.layout.group.railShow']}`,
  side: `${en['shell.layout.group.rail']} ${en['shell.layout.group.side']}`,
  topColour: `${en['shell.layout.group.colours']} ${en['shell.layout.group.topColour']}`,
  railColour: `${en['shell.layout.group.colours']} ${en['shell.layout.group.railColour']}`,
  theme: `${en['shell.layout.group.display']} ${en['shell.layout.group.theme']}`,
  density: `${en['shell.layout.group.display']} ${en['shell.layout.group.density']}`,
};

const availableRows = navLayouts.filter((row) => isAvailable(row, navParts));

describe('LayoutControls', () => {
  it('shows each group as a radio group named with its section, in order', () => {
    setup();
    const groups = screen.getAllByRole('radiogroup');
    const names = groups.map((el) => {
      const ids = (el.getAttribute('aria-labelledby') ?? '').split(' ');
      return ids.map((id) => document.getElementById(id)?.textContent).join(' ');
    });
    expect(names).toEqual(Object.values(groupNames));
    // One accessible-name check per group, not one role query over the whole tree for each.
    groups.forEach((group, index) => {
      expect(group).toHaveAccessibleName(Object.values(groupNames)[index]);
    });
  });

  it('names every colour and every available row from the catalogue', () => {
    for (const id of chromeColourIds) {
      const key = `shell.layout.colour.${id}`;
      expect(key in en, key).toBe(true);
      expect(en[key as MessageKey].length, key).toBeGreaterThan(0);
    }
    for (const row of availableRows) {
      expect(en[row.nameKey].length, row.nameKey).toBeGreaterThan(0);
    }
  });

  it('#562 TC1 offers floor density only where a screen allows it', () => {
    setup();
    expect(group(groupNames.density).queryByLabelText(en['shell.layout.density.floor'])).toBeNull();
    cleanup();
    setup(undefined, ['compact', 'comfortable', 'spacious', 'floor']);
    expect(
      group(groupNames.density).getByLabelText(en['shell.layout.density.floor'], {
        selector: 'input[type="radio"]',
      }),
    ).toBeTruthy();
  });

  it('picks a density', async () => {
    const { draft, user } = setup({ density: 'comfortable' });
    await pick(
      user,
      group(groupNames.density).getByRole('radio', { name: en['shell.layout.density.compact'] }),
    );
    expect(draft().density).toBe('compact');
  });

  it('turns the tabs bar on and off between Navigation and Rail, in the draft', async () => {
    const { draft, user } = setup();
    const tabs = group(groupNames.tabs);
    expect(tabs.getByRole('radio', { name: en['shell.layout.tabs.off'] })).toBeChecked();
    await pick(user, tabs.getByRole('radio', { name: en['shell.layout.tabs.on'] }));
    expect(draft().tabs).toBe(true);
    expect(tabs.getByRole('radio', { name: en['shell.layout.tabs.on'] })).toBeChecked();
    await pick(user, tabs.getByRole('radio', { name: en['shell.layout.tabs.off'] }));
    expect(draft().tabs).toBe(false);
  });

  it('picks the Light preset and checks its radio', async () => {
    const { draft, user } = setup();
    const presets = group(groupNames.presets);
    await pick(user, presets.getByRole('radio', { name: en['shell.layout.preset.light'] }));
    expect(draft().topColour).toBe('cloud');
    expect(draft().railColour).toBe('cloud');
    expect(presets.getByRole('radio', { name: en['shell.layout.preset.light'] })).toBeChecked();
  });

  it('has one navigation tile per available row, and picking one sets the layout', async () => {
    const { draft, user } = setup();
    const tiles = group(groupNames.navigation);
    expect(tiles.getAllByRole('radio')).toHaveLength(availableRows.length);
    const target = availableRows.find((row) => row.id !== draft().nav);
    if (!target) {
      throw new Error('need a second available row');
    }
    await pick(user, tiles.getByRole('radio', { name: en[target.nameKey] }));
    expect(draft().nav).toBe(target.id);
    expect(tiles.getByRole('radio', { name: en[target.nameKey] })).toBeChecked();
  });

  it('picks a top bar colour by name and shows the chosen name beside that group', async () => {
    const { draft, user } = setup();
    const top = group(groupNames.topColour);
    expect(top.getAllByRole('radio')).toHaveLength(chromeColourIds.length);
    await pick(user, top.getByRole('radio', { name: 'Mist teal' }));
    expect(draft().topColour).toBe('mist');
    expect(top.getByRole('radio', { name: 'Mist teal' })).toBeChecked();
    const label = screen.getByText(en['shell.layout.group.topColour']);
    expect(within(label.parentElement as HTMLElement).getByText('Mist teal')).toBeVisible();
  });

  it('keeps Hidden checked in the Show group when the rail is hidden', () => {
    setup({ rail: 'hidden' });
    expect(
      group(groupNames.show).getByRole('radio', { name: en['shell.layout.rail.hidden'] }),
    ).toBeChecked();
  });

  it('disables Show and the rail colour by the parts the row has, and says why', () => {
    const withRail = navLayouts.find((row) => row.regions.rail);
    const treeOnly = navLayouts.find(
      (row) => !row.regions.rail && row.regions.side === 'side-tree',
    );
    const neither = navLayouts.find((row) => !row.regions.rail && row.regions.side !== 'side-tree');
    if (!withRail || !treeOnly || !neither) {
      throw new Error('missing a kind of row');
    }
    const { api } = setup({ rail: 'icons' });
    const radios = (name: string) => group(name).getAllByRole('radio') as HTMLInputElement[];
    const disabled = (name: string) => radios(name).every((radio) => radio.disabled);
    const enabled = (name: string) => radios(name).every((radio) => !radio.disabled);
    const showHint = en['shell.layout.rail.unavailable'];
    const colourHint = en['shell.layout.railColour.unavailable'];

    act(() => api().set({ nav: withRail.id }));
    expect(enabled(groupNames.show)).toBe(true);
    expect(enabled(groupNames.railColour)).toBe(true);
    expect(screen.queryByText(showHint)).toBeNull();
    expect(screen.queryByText(colourHint)).toBeNull();

    act(() => api().set({ nav: treeOnly.id }));
    expect(disabled(groupNames.show)).toBe(true);
    expect(enabled(groupNames.railColour)).toBe(true);
    expect(screen.getByText(showHint)).toBeVisible();
    expect(screen.queryByText(colourHint)).toBeNull();

    act(() => api().set({ nav: neither.id }));
    expect(disabled(groupNames.show)).toBe(true);
    expect(disabled(groupNames.railColour)).toBe(true);
    expect(screen.getByRole('radiogroup', { name: groupNames.show })).toHaveAccessibleDescription(
      showHint,
    );
    expect(
      screen.getByRole('radiogroup', { name: groupNames.railColour }),
    ).toHaveAccessibleDescription(colourHint);
    expect(
      group(groupNames.show).getByRole('radio', { name: en['shell.layout.rail.icons'] }),
    ).toBeChecked();
  });

  describe('from the keyboard', () => {
    type Case = {
      name: string;
      values: readonly string[];
      read(draft: LayoutConfig, preset: string | null): string | null;
    };
    const cases: Case[] = [
      {
        name: groupNames.presets,
        values: availablePresets.map((entry) => entry.key),
        read: (_draft, preset) => preset,
      },
      {
        name: groupNames.navigation,
        values: availableRows.map((row) => row.id),
        read: (draft) => draft.nav,
      },
      { name: groupNames.show, values: ['labels', 'icons', 'hidden'], read: (d) => d.rail },
      { name: groupNames.side, values: ['start', 'end'], read: (d) => d.navSide },
      { name: groupNames.topColour, values: chromeColourIds, read: (d) => d.topColour },
      { name: groupNames.railColour, values: chromeColourIds, read: (d) => d.railColour },
      { name: groupNames.theme, values: ['light', 'dark'], read: (d) => d.theme },
      {
        name: groupNames.density,
        values: ['compact', 'comfortable', 'spacious'],
        read: (d) => d.density,
      },
    ];

    it.each(cases)(
      'reaches $name with tab and moves to the next option with an arrow',
      async (c) => {
        const { api, user } = setup();
        const element = screen.getByRole('radiogroup', { name: c.name });
        for (let press = 0; press < 60 && !element.contains(document.activeElement); press++) {
          await user.tab();
        }
        expect(element.contains(document.activeElement)).toBe(true);
        const at = within(element)
          .getAllByRole('radio')
          .indexOf(document.activeElement as HTMLElement);
        expect(at).toBeGreaterThanOrEqual(0);
        await user.keyboard('{ArrowRight}');
        expect(c.read(api().draft, api().preset)).toBe(c.values[(at + 1) % c.values.length]);
      },
    );

    it('skips a group that is off, and none of its radios can take focus', async () => {
      const noRail = navLayouts.find(
        (row) => !row.regions.rail && row.regions.side !== 'side-tree',
      );
      if (!noRail) {
        throw new Error('no row without a rail');
      }
      const { api, user } = setup();
      act(() => api().set({ nav: noRail.id }));
      const off = [groupNames.show, groupNames.railColour].map((name) =>
        screen.getByRole('radiogroup', { name }),
      );
      // One full turn of the Tab key is enough: it stops when a control comes round again.
      const visited = new Set<Element | null>();
      for (let press = 0; press < 30 && !visited.has(document.activeElement); press++) {
        visited.add(document.activeElement);
        await user.tab();
        for (const element of off) {
          expect(element.contains(document.activeElement)).toBe(false);
        }
      }
      for (const element of off) {
        for (const radio of within(element).getAllByRole('radio')) {
          radio.focus();
          expect(document.activeElement).not.toBe(radio);
        }
      }
    });
  });

  it('writes nothing to storage while the draft changes', async () => {
    const { storage, user } = setup();
    const before = storage.writes.length;
    await pick(
      user,
      group(groupNames.theme).getByRole('radio', { name: en['shell.layout.theme.dark'] }),
    );
    expect(storage.writes.length).toBe(before);
  });

  describe('swatches as rendered', () => {
    // A colour as the browser reads it, so a hex token and the computed inline style compare equal.
    const normal = (colour: string) => {
      const probe = document.createElement('span');
      probe.style.color = colour;
      return probe.style.color;
    };
    const swatchLabel = (name: string, colour: string) =>
      group(name).getByRole('radio', { name: colour }).closest('label') as HTMLElement;

    it.each(['light', 'dark'] as const)(
      'edges the selected and the other swatches from the tokens, and ticks only the selected (%s)',
      (scheme) => {
        const seen: { token?: GlobalToken } = {};
        function TokenProbe() {
          seen.token = theme.useToken().token;
          return null;
        }
        render(
          <LayoutProvider
            storage={memoryStorage()}
            initialLayout={{ ...classicPatch, theme: scheme, topColour: 'teal' }}
          >
            <LayoutControls />
            <TokenProbe />
          </LayoutProvider>,
        );
        const token = seen.token as GlobalToken;
        const selected = swatchLabel(groupNames.topColour, en['shell.layout.colour.teal']);
        const other = swatchLabel(groupNames.topColour, en['shell.layout.colour.cloud']);
        expect(normal(selected.style.borderTopColor)).toBe(normal(token.colorText));
        expect(normal(other.style.borderTopColor)).toBe(normal(token.colorBorder));
        expect(Number.parseFloat(selected.style.borderTopWidth)).toBeGreaterThan(
          Number.parseFloat(other.style.borderTopWidth),
        );
        expect(selected.querySelector('[data-swatch-tick]')).not.toBeNull();
        expect(other.querySelector('[data-swatch-tick]')).toBeNull();
        cleanup();
      },
    );

    it('draws every tile and swatch as its own rounded choice, with the antd overlap cancelled', () => {
      const seen: { token?: GlobalToken } = {};
      function TokenProbe() {
        seen.token = theme.useToken().token;
        return null;
      }
      render(
        <LayoutProvider storage={memoryStorage()}>
          <LayoutControls />
          <TokenProbe />
        </LayoutProvider>,
      );
      const token = seen.token as GlobalToken;
      const labels = [
        ...group(groupNames.navigation).getAllByRole('radio'),
        ...group(groupNames.topColour).getAllByRole('radio'),
        ...group(groupNames.railColour).getAllByRole('radio'),
      ].map((radio) => radio.closest('label') as HTMLElement);
      expect(labels.length).toBeGreaterThan(availableRows.length);
      for (const label of labels) {
        expect(label.style.borderRadius).toBe(`${token.borderRadius}px`);
        expect(Number.parseFloat(label.style.borderRadius)).toBeGreaterThan(0);
        expect(Number.parseFloat(label.style.marginInlineEnd)).toBe(0);
        expect(label.style.borderStyle).toBe('solid');
        expect(Number.parseFloat(label.style.borderTopWidth)).toBeGreaterThan(0);
      }
    });

    it('lowers the opacity of the swatches of a group that is off, and only those', () => {
      const noRail = navLayouts.find(
        (row) => !row.regions.rail && row.regions.side !== 'side-tree',
      );
      if (!noRail) {
        throw new Error('no row without a rail');
      }
      const seen: { token?: GlobalToken } = {};
      function TokenProbe() {
        seen.token = theme.useToken().token;
        return null;
      }
      const ref: { api?: ReturnType<typeof useLayoutDraft> } = {};
      function Probe() {
        ref.api = useLayoutDraft();
        return null;
      }
      render(
        <LayoutProvider storage={memoryStorage()}>
          <LayoutControls />
          <TokenProbe />
          <Probe />
        </LayoutProvider>,
      );
      const token = seen.token as GlobalToken;
      const opacities = (name: string) =>
        group(name)
          .getAllByRole('radio')
          .map((radio) => (radio.closest('label') as HTMLElement).style.opacity);
      expect(opacities(groupNames.railColour).every((value) => value === '')).toBe(true);
      act(() => ref.api?.set({ nav: noRail.id }));
      expect(opacities(groupNames.railColour)).toEqual(
        chromeColourIds.map(() => String(token.opacityLoading)),
      );
      expect(opacities(groupNames.topColour).every((value) => value === '')).toBe(true);
    });

    it('draws a tick that reaches 3:1 on its own fill, in both schemes', () => {
      for (const scheme of ['light', 'dark'] as const) {
        for (const id of chromeColourIds) {
          const set = chromeSet(id, scheme);
          expect(contrastRatio(set.text, set.bg), `${id} ${scheme}`).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it('keeps the edge and the focus ring at 3:1 on the panel colours the controls can sit on', () => {
      // This is what keeps a swatch whose fill is close to the page colour (Cloud on white) visible:
      // its fill does not need to differ from the panel, because its edge does.
      for (const scheme of ['light', 'dark'] as const) {
        const token = theme.getDesignToken(buildTheme(scheme, 'compact'));
        const ring = extraTokens(scheme, 'compact').colorFocusRing;
        for (const panel of [token.colorBgContainer, token.colorBgLayout]) {
          expect(contrastRatio(token.colorBorder, panel), `edge ${scheme}`).toBeGreaterThanOrEqual(
            3,
          );
          expect(contrastRatio(ring, panel), `ring ${scheme}`).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it('has the focus rule for the tile class, and a swatch and a tile carry it on the label that holds the focused input', async () => {
      const css = readFileSync(join(__dirname, '../../../theme/focus.css'), 'utf8');
      expect(css).toMatch(
        /\.lq-root\s+\.lq-choice-tile:has\(:focus-visible\)\s*\{\s*outline:\s*2px\s+solid\s+var\(--lq-color-focus-ring\)\s*;/,
      );
      const { user } = setup();
      // The group puts only its checked tile in the tab order (classicPatch selects ink).
      const swatchRadio = group(groupNames.topColour)
        .getAllByRole('radio')
        .find((radio) => (radio as HTMLInputElement).checked) as HTMLElement;
      const tileRadio = group(groupNames.navigation)
        .getAllByRole('radio')
        .find((radio) => (radio as HTMLInputElement).checked) as HTMLElement;
      for (const radio of [swatchRadio, tileRadio]) {
        const wrapper = radio.closest('label') as HTMLElement;
        expect(wrapper).toHaveClass('lq-choice-tile');
        expect(wrapper.closest('.lq-root')).not.toBeNull();
        for (let press = 0; press < 60 && document.activeElement !== radio; press++) {
          await user.tab();
        }
        expect(document.activeElement).toBe(radio);
        expect(wrapper.contains(document.activeElement)).toBe(true);
      }
    });
  });
});
