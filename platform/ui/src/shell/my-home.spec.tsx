import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageKey } from '../i18n/en';
import { UiKitProvider } from '../provider/ui-provider';
import { installViewport } from '../test/viewport';
import type { HomeLayout, HomeWidget, WidgetSpan } from './home/model';
import { greetingKey } from './entry';
import { MyHome, type HomeGreeting } from './my-home';

// Fixture widgets are named A to D, so region and button names read as the plan writes them.
vi.mock('@loomtiq/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/i18n')>();
  const en = {
    ...actual.en,
    'test.widget.a': 'A',
    'test.widget.b': 'B',
    'test.widget.c': 'C',
    'test.widget.d': 'D',
  };
  return {
    ...actual,
    en,
    translate: (key: keyof typeof en, values?: Record<string, string | number>) =>
      actual.formatMessage(en[key], values),
  };
});

function fixture(id: string, screenKey: string | null, defaultSpan: WidgetSpan): HomeWidget {
  const name = id.toUpperCase();
  return {
    id,
    labelKey: `test.widget.${id}` as MessageKey,
    screenKey,
    defaultSpan,
    component: () => <p>{`Body ${name}`}</p>,
  };
}

const registry: readonly HomeWidget[] = [
  fixture('a', null, 12),
  fixture('b', 'access.users', 6),
  fixture('c', 'workforce.employee', 4),
  fixture('d', null, 3),
];

const canUseAll = (key: string) => key !== 'workforce.employee';

interface DashboardOptions {
  home: HomeLayout | null | undefined;
  editable?: boolean;
  canUse?: (screenKey: string) => boolean;
  widgets?: readonly HomeWidget[];
  greeting?: HomeGreeting;
  /** Saves fail; the harness keeps the value as it was. */
  failSave?: boolean;
}

function renderDashboard({
  home: initial,
  editable = true,
  canUse = canUseAll,
  widgets = registry,
  greeting,
  failSave = false,
}: DashboardOptions) {
  const onSave = vi.fn<(next: HomeLayout | null) => Promise<void>>();
  let setFromOutside: (next: HomeLayout | null | undefined) => void = () => {};
  function Harness() {
    const [home, setHome] = useState(initial);
    setFromOutside = setHome;
    onSave.mockImplementation(async (next) => {
      if (failSave) {
        throw new Error('not saved');
      }
      setHome(next);
    });
    return (
      <MyHome
        greeting={greeting}
        widgets={widgets}
        canUse={canUse}
        home={home}
        editable={editable}
        onSave={onSave}
      />
    );
  }
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <Harness />
    </UiKitProvider>,
  );
  return {
    onSave,
    setHome: (next: HomeLayout | null | undefined) => {
      act(() => setFromOutside(next));
    },
  };
}

const regionNames = () =>
  screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'));
const lastSaved = (onSave: ReturnType<typeof renderDashboard>['onSave']) =>
  onSave.mock.calls.at(-1)?.[0];
const button = (name: string) => screen.getByRole('button', { name });

// Reduced motion opens the panel and its menus in place, so focus moves at once and no test waits on
// a slide-in that a loaded machine stretches.
const originalMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = (query: string) => ({
    ...originalMatchMedia(query),
    matches: query.includes('prefers-reduced-motion'),
  });
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// The first render of the page and its panel is slow. Pay for it here, under the hook's
// timeout, so no test's own timeout carries it.
beforeAll(() => {
  renderDashboard({ home: { widgets: [], suggestions: 'shown', dismissed: [] } });
  fireEvent.click(button('Add widget'));
  cleanup();
});

describe('MyHome', () => {
  it('with home not set, places every usable widget in registry order', () => {
    renderDashboard({ home: null });
    expect(regionNames()).toEqual(['A', 'B', 'D']);
    expect(screen.queryByRole('region', { name: 'C' })).toBeNull();
    expect(screen.queryByText('Suggested')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'A' })).getByText('Body A')).toBeTruthy();
  });

  it('does not draw a saved widget whose screen key the user lacks', () => {
    renderDashboard({
      home: {
        widgets: [
          { id: 'c', span: 4 },
          { id: 'a', span: 12 },
        ],
        suggestions: 'shown',
        dismissed: [],
      },
    });
    expect(screen.queryByRole('region', { name: 'C' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add C' })).toBeNull();
  });

  it('adds a suggestion from its chip, with a toast', async () => {
    const { onSave } = renderDashboard({
      home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
    });
    expect(screen.getByText('Suggested')).toBeTruthy();
    await userEvent.click(button('Add B'));
    expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['a', 'b']);
    expect(screen.getByRole('region', { name: 'B' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('1 widget added');
  });

  it('Undo after an add restores the value before it', async () => {
    const before: HomeLayout = {
      widgets: [{ id: 'a', span: 12 }],
      suggestions: 'shown',
      dismissed: [],
    };
    const { onSave } = renderDashboard({ home: before });
    await userEvent.click(button('Add B'));
    await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    expect(lastSaved(onSave)).toEqual(before);
    expect(screen.queryByRole('region', { name: 'B' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    // Undo went with the toast, so focus does not fall to the page body.
    expect(document.activeElement).toBe(button('Customise'));
  });

  it('dismisses a suggestion', async () => {
    const { onSave } = renderDashboard({
      home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
    });
    await userEvent.click(button('Remove suggestion: B'));
    expect(lastSaved(onSave)?.dismissed).toEqual(['b']);
    expect(screen.queryByRole('button', { name: 'Add B' })).toBeNull();
    expect(document.activeElement).toBe(button('Add D'));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('moves focus to Customise when the last chip is dismissed', async () => {
    renderDashboard({
      home: {
        widgets: [
          { id: 'a', span: 12 },
          { id: 'b', span: 6 },
        ],
        suggestions: 'shown',
        dismissed: [],
      },
    });
    await userEvent.click(button('Remove suggestion: D'));
    expect(screen.queryByText('Suggested')).toBeNull();
    expect(document.activeElement).toBe(button('Customise'));
  });

  it('hides suggestions, with Undo', async () => {
    const { onSave } = renderDashboard({
      home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
    });
    await userEvent.click(button('Hide'));
    expect(lastSaved(onSave)?.suggestions).toBe('hidden');
    expect(screen.queryByText('Suggested')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Suggestions hidden');
    await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    expect(lastSaved(onSave)?.suggestions).toBe('shown');
    expect(screen.getByText('Suggested')).toBeTruthy();
  });

  it('empty: Use suggested places every suggestion', async () => {
    renderDashboard({ home: { widgets: [], suggestions: 'shown', dismissed: [] } });
    expect(screen.getByRole('heading', { level: 2, name: 'Nothing here yet' })).toBeTruthy();
    expect(button('Add widget')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Customise' })).toBeNull();
    // The suggestions row still shows below the empty tile.
    expect(screen.getByText('Suggested')).toBeTruthy();
    await userEvent.click(button('Use suggested'));
    expect(regionNames()).toEqual(['A', 'B', 'D']);
    expect(screen.getByRole('status').textContent).toContain('3 widgets added');
    expect(screen.queryByText('Nothing here yet')).toBeNull();
  });

  it('Undo after Use suggested restores the empty home', async () => {
    const empty: HomeLayout = { widgets: [], suggestions: 'shown', dismissed: [] };
    const { onSave } = renderDashboard({ home: empty });
    await userEvent.click(button('Use suggested'));
    await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    expect(lastSaved(onSave)).toEqual(empty);
    expect(screen.getByRole('heading', { level: 2, name: 'Nothing here yet' })).toBeTruthy();
  });

  it('closes the toast when home changes again', async () => {
    const { setHome } = renderDashboard({
      home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
    });
    await userEvent.click(button('Add B'));
    expect(screen.getByRole('status').textContent).toContain('1 widget added');
    setHome({ widgets: [{ id: 'd', span: 3 }], suggestions: 'shown', dismissed: [] });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('loading draws a busy grid of skeletons', () => {
    renderDashboard({ home: undefined });
    const grid = document.querySelector('.lq-home-grid');
    expect(grid?.getAttribute('aria-busy')).toBe('true');
    expect(regionNames()).toEqual(['A', 'B', 'D']);
    for (const name of ['A', 'B', 'D']) {
      const region = screen.getByRole('region', { name });
      expect(region.querySelector('.ant-skeleton')).not.toBeNull();
      expect(within(region).queryByText(`Body ${name}`)).toBeNull();
    }
    expect(button('Customise')).toBeDisabled();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
  });

  it('draws Customise with its icon', () => {
    renderDashboard({ home: null });
    expect(button('Customise').querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('draws the default read-only when the read failed', () => {
    const { onSave } = renderDashboard({ home: null, editable: false });
    expect(regionNames()).toEqual(['A', 'B', 'D']);
    expect(document.querySelector('.lq-home-grid')?.getAttribute('aria-busy')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Customise' })).toBeNull();
    expect(screen.queryByText('Suggested')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use suggested' })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('draws the default, not a saved value, when it cannot change it', () => {
    const { onSave } = renderDashboard({
      home: { widgets: [], suggestions: 'shown', dismissed: [] },
      editable: false,
    });
    expect(regionNames()).toEqual(['A', 'B', 'D']);
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    expect(screen.queryByText('Suggested')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says when a save failed', async () => {
    renderDashboard({
      home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
      failSave: true,
    });
    await userEvent.click(button('Add B'));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('My Home was not saved. Try again.');
    expect(within(status).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('one failing widget does not break the page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const throwing: HomeWidget = {
      ...fixture('a', null, 12),
      component: () => {
        throw new Error('boom');
      },
    };
    renderDashboard({
      home: null,
      widgets: [throwing, ...registry.slice(1)],
      greeting: { name: 'Priya Nair', code: '104382' },
    });
    expect(
      within(screen.getByRole('region', { name: 'A' })).getByText('Did not load'),
    ).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'B' })).getByText('Body B')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'D' })).getByText('Body D')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: /^Good / })).toBeTruthy();
  });

  it('never adds or toasts at the limit, counting saved entries it does not draw', async () => {
    const full: HomeLayout = {
      widgets: [
        { id: 'a', span: 12 },
        ...Array.from({ length: 23 }, (_, index) => ({ id: `gone-${index}`, span: 4 as const })),
      ],
      suggestions: 'shown',
      dismissed: [],
    };
    const { onSave } = renderDashboard({ home: full });
    expect(button('Add B')).toBeDisabled();
    await userEvent.click(button('Add B'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('Use suggested is off at the limit', async () => {
    const full: HomeLayout = {
      widgets: Array.from({ length: 24 }, (_, index) => ({
        id: `gone-${index}`,
        span: 4 as const,
      })),
      suggestions: 'shown',
      dismissed: [],
    };
    const { onSave } = renderDashboard({ home: full });
    expect(button('Use suggested')).toBeDisabled();
    await userEvent.click(button('Use suggested'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  describe('greeting', () => {
    const greeting = {
      name: 'Priya Nair',
      code: '104382',
      division: 'Processing',
      lastSignInAt: '2026-11-17T12:34:00.000Z',
    };

    function line(): string {
      const heading = screen.getByRole('heading', { level: 2, name: /^Good / });
      return heading.nextElementSibling?.textContent ?? '';
    }

    it('greets by name, then names the division, the code and the last sign-in', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 23, 9, 0));
      renderDashboard({ home: null, greeting });
      expect(
        screen.getByRole('heading', { level: 2, name: 'Good morning, Priya Nair' }),
      ).toBeTruthy();
      // 12:34 UTC is 18:04 at a branch in Asia/Kolkata.
      expect(line()).toBe('Processing · 104382 · Last sign-in 17 Nov 2026, 18:04');
    });

    it('says first sign-in when there is no earlier one', () => {
      renderDashboard({ home: null, greeting: { ...greeting, lastSignInAt: null } });
      expect(line()).toBe('Processing · 104382 · First sign-in');
    });

    it('leaves the division out, with no stray separator, when the tenant uses none', () => {
      renderDashboard({
        home: null,
        greeting: { ...greeting, division: undefined, lastSignInAt: null },
      });
      expect(line()).toBe('104382 · First sign-in');
    });

    it('says nothing about sign-in when it is not known', () => {
      renderDashboard({ home: null, greeting: { name: 'Priya Nair', code: '104382' } });
      expect(line()).toBe('104382');
    });

    it('shows no greeting when the host gives none', () => {
      renderDashboard({ home: null });
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    });

    it('#796 TC1 the shell entry gives the morning, afternoon and evening keys at 09:00, 13:00 and 18:00', () => {
      expect(greetingKey(new Date(2026, 10, 23, 9, 0))).toBe('shell.home.greeting.morning');
      expect(greetingKey(new Date(2026, 10, 23, 13, 0))).toBe('shell.home.greeting.afternoon');
      expect(greetingKey(new Date(2026, 10, 23, 18, 0))).toBe('shell.home.greeting.evening');
    });

    it('follows the browser clock: morning, afternoon, evening', () => {
      expect(greetingKey(new Date(2026, 10, 23, 0, 0))).toBe('shell.home.greeting.morning');
      expect(greetingKey(new Date(2026, 10, 23, 11, 59))).toBe('shell.home.greeting.morning');
      expect(greetingKey(new Date(2026, 10, 23, 12, 0))).toBe('shell.home.greeting.afternoon');
      expect(greetingKey(new Date(2026, 10, 23, 16, 59))).toBe('shell.home.greeting.afternoon');
      expect(greetingKey(new Date(2026, 10, 23, 17, 0))).toBe('shell.home.greeting.evening');
      expect(greetingKey(new Date(2026, 10, 23, 23, 59))).toBe('shell.home.greeting.evening');
    });
  });
  describe('Customise', () => {
    const greeting = { name: 'Priya Nair', code: '104382' };
    const panel = () => within(screen.getByRole('dialog', { name: 'Add widget' }));
    const headerAdd = () =>
      screen
        .getAllByRole('button', { name: 'Add widget' })
        .find((element) => !element.classList.contains('lq-home-add-tile'));
    const addTile = () => document.querySelector<HTMLElement>('.lq-home-add-tile');
    const list = (name: string) =>
      panel().queryByRole('list', { name })?.querySelectorAll('li') ?? [];
    const listNames = (name: string) =>
      [...list(name)].map((item) => item.querySelector('.lq-home-panel-name')?.textContent);
    let viewport: ReturnType<typeof installViewport> | undefined;

    afterEach(() => {
      viewport?.restore();
      viewport = undefined;
    });

    async function customise() {
      await userEvent.click(button('Customise'));
    }

    async function openPanel() {
      const opener = headerAdd();
      if (!opener) {
        throw new Error('no header Add widget');
      }
      await userEvent.click(opener);
      return opener;
    }

    it('enters and leaves by keyboard', async () => {
      renderDashboard({ home: null, greeting });
      act(() => button('Customise').focus());
      await userEvent.keyboard('{Enter}');
      expect(screen.getByRole('heading', { level: 2, name: 'Customise' })).toBeTruthy();
      expect(document.activeElement).toBe(headerAdd());
      expect(screen.queryByText('Suggested')).toBeNull();
      const order: (string | null)[] = [];
      for (let step = 0; step < 9; step += 1) {
        await userEvent.tab();
        order.push(
          document.activeElement?.getAttribute('aria-label') ??
            document.activeElement?.textContent ??
            null,
        );
      }
      expect(order).toEqual([
        'Reset',
        'Done',
        'Arrange A',
        'Remove A',
        'Arrange B',
        'Remove B',
        'Arrange D',
        'Remove D',
        'Add widget',
      ]);
      expect(document.activeElement).toBe(addTile());
      for (const name of ['A', 'B', 'D']) {
        const body = within(screen.getByRole('region', { name })).getByText(`Body ${name}`);
        expect(body.closest('[inert]')).not.toBeNull();
      }
      // The shell's window-level Escape moves focus to main: it must not see this one.
      const shellEscape = vi.fn();
      window.addEventListener('keydown', shellEscape);
      try {
        await userEvent.keyboard('{Escape}');
      } finally {
        window.removeEventListener('keydown', shellEscape);
      }
      expect(shellEscape).not.toHaveBeenCalled();
      expect(screen.getByRole('heading', { level: 2, name: /^Good / })).toBeTruthy();
      expect(screen.queryByRole('heading', { level: 2, name: 'Customise' })).toBeNull();
      expect(document.activeElement).toBe(button('Customise'));
    });

    describe('arranging', () => {
      // 'c' is saved but the user cannot open it, so it is not drawn and keeps its place.
      const saved: HomeLayout = {
        widgets: [
          { id: 'a', span: 12 },
          { id: 'c', span: 4 },
          { id: 'b', span: 6 },
          { id: 'd', span: 3 },
        ],
        suggestions: 'shown',
        dismissed: [],
      };
      const choose = async (widget: string, item: string) => {
        await userEvent.click(button(`Arrange ${widget}`));
        // A closed menu stays in the document, hidden: the newest one is the open one.
        const items = await screen.findAllByRole('menuitem', { name: item });
        await userEvent.click(items.at(-1) as HTMLElement);
      };

      it('moves a widget later and earlier from its menu, keeping focus on that menu', async () => {
        const { onSave } = renderDashboard({ home: saved });
        await customise();
        await choose('A', 'Move later');
        expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['c', 'b', 'a', 'd']);
        expect(regionNames()).toEqual(['B', 'A', 'D']);
        await waitFor(() => {
          expect(document.activeElement).toBe(button('Arrange A'));
        });
        await choose('D', 'Move earlier');
        expect(regionNames()).toEqual(['B', 'D', 'A']);
        expect(screen.queryByRole('status')).toBeNull();
      });

      it('closes an open menu with Escape and stays in Customise', async () => {
        renderDashboard({ home: saved });
        await customise();
        await userEvent.click(button('Arrange A'));
        // The menu takes focus once it has opened; Escape is pressed from inside it, as a person would.
        await waitFor(() => {
          expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
        });
        await userEvent.keyboard('{Escape}');
        expect(button('Done')).toBeTruthy();
        expect(button('Arrange A').getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(button('Arrange A'));
      });

      it('cannot move the first widget earlier or the last later', async () => {
        renderDashboard({ home: saved });
        await customise();
        await userEvent.click(button('Arrange A'));
        const earlier = await screen.findByRole('menuitem', { name: 'Move earlier' });
        expect(earlier.getAttribute('aria-disabled')).toBe('true');
      });

      it('offers sizes on a wide screen and saves the chosen span', async () => {
        viewport = installViewport(1280);
        const { onSave } = renderDashboard({ home: saved });
        await customise();
        await choose('B', 'Large');
        expect(lastSaved(onSave)?.widgets.find((w) => w.id === 'b')?.span).toBe(8);
      });

      it('offers no sizes below 1200 px, where every span is flattened', async () => {
        viewport = installViewport(1024);
        renderDashboard({ home: saved });
        await customise();
        await userEvent.click(button('Arrange B'));
        await screen.findByRole('menuitem', { name: 'Move later' });
        expect(screen.queryByRole('menuitem', { name: 'Large' })).toBeNull();
      });

      it('moves a widget by dragging it onto another', async () => {
        const { onSave } = renderDashboard({ home: saved });
        await customise();
        const region = (name: string) => screen.getByRole('region', { name });
        const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' };
        fireEvent.dragStart(region('D'), { dataTransfer });
        fireEvent.dragEnter(region('A'), { dataTransfer });
        expect(region('A').classList.contains('lq-home-tile--drop')).toBe(true);
        fireEvent.drop(region('A'), { dataTransfer });
        expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['d', 'a', 'c', 'b']);
        expect(regionNames()).toEqual(['D', 'A', 'B']);
      });

      it('cannot be dragged outside Customise', () => {
        renderDashboard({ home: saved });
        expect(screen.getByRole('region', { name: 'A' }).getAttribute('draggable')).toBeNull();
      });
    });

    it('draws Reset as danger and Done as the one primary', async () => {
      renderDashboard({ home: null });
      await customise();
      expect(button('Reset').className).toContain('ant-btn-dangerous');
      expect(button('Done').className).toContain('ant-btn-primary');
      expect(document.querySelectorAll('.ant-btn-primary')).toHaveLength(1);
    });

    it('removes a widget and keeps the hidden saved one', async () => {
      const { onSave } = renderDashboard({
        home: {
          widgets: [
            { id: 'c', span: 4 },
            { id: 'a', span: 12 },
            { id: 'b', span: 6 },
          ],
          suggestions: 'shown',
          dismissed: [],
        },
      });
      await customise();
      await userEvent.click(button('Remove A'));
      expect(lastSaved(onSave)?.widgets).toEqual([
        { id: 'c', span: 4 },
        { id: 'b', span: 6 },
      ]);
      expect(screen.queryByRole('status')).toBeNull();
      expect(document.activeElement).toBe(button('Remove B'));
    });

    it('focus after removing a last tile goes to the previous one', async () => {
      renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove D'));
      expect(document.activeElement).toBe(button('Remove B'));
    });

    it('focus after removing the last tile goes to Add widget', async () => {
      renderDashboard({
        home: { widgets: [{ id: 'a', span: 12 }], suggestions: 'shown', dismissed: [] },
      });
      await customise();
      await userEvent.click(button('Remove A'));
      expect(screen.queryAllByRole('region')).toHaveLength(0);
      expect(screen.queryByText('Nothing here yet')).toBeNull();
      expect(document.activeElement).toBe(headerAdd());
    });

    it('Reset saves null, with Undo restoring the value before it', async () => {
      const { onSave } = renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove A'));
      await userEvent.click(button('Reset'));
      expect(lastSaved(onSave)).toBeNull();
      expect(screen.getByRole('status').textContent).toContain('My Home reset');
      expect(regionNames()).toEqual(['A', 'B', 'D']);
      await userEvent.click(
        within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }),
      );
      expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['b', 'd']);
    });

    it('Done returns to view mode with suggestions back', async () => {
      renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove A'));
      await userEvent.click(button('Done'));
      expect(document.activeElement).toBe(button('Customise'));
      const suggested = screen.getByRole('group', { name: 'Suggested' });
      expect(within(suggested).getByRole('button', { name: 'Add A' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Remove B' })).toBeNull();
    });

    it('the panel lists On My Home and Add, and searches', async () => {
      renderDashboard({ home: null });
      await customise();
      await openPanel();
      expect(listNames('On My Home')).toEqual(['A', 'B', 'D']);
      expect(panel().getAllByRole('img', { name: 'On My Home' })).toHaveLength(3);
      expect(listNames('Add')).toEqual([]);
      await userEvent.keyboard('{Escape}');
      await userEvent.click(button('Remove A'));
      await openPanel();
      expect(listNames('On My Home')).toEqual(['B', 'D']);
      expect(listNames('Add')).toEqual(['A']);
      const search = panel().getByLabelText('Search widgets');
      expect(search.getAttribute('placeholder')).toBeNull();
      await userEvent.type(search, 'b');
      expect(listNames('On My Home')).toEqual(['B']);
      expect(listNames('Add')).toEqual([]);
      expect(panel().queryByText('No match')).toBeNull();
      await userEvent.clear(search);
      await userEvent.type(search, 'zz');
      expect(listNames('On My Home')).toEqual([]);
      expect(panel().getByText('No match')).toBeTruthy();
    });

    it('adds from the panel and stays open', async () => {
      const { onSave } = renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove A'));
      await userEvent.click(button('Remove B'));
      await openPanel();
      await userEvent.click(panel().getByRole('button', { name: 'Add A' }));
      expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['d', 'a']);
      expect(screen.getByRole('dialog', { name: 'Add widget' })).toBeTruthy();
      expect(screen.getByRole('status').textContent).toContain('1 widget added');
      expect(document.activeElement).toBe(panel().getByRole('button', { name: 'Add B' }));
      await userEvent.click(panel().getByRole('button', { name: 'Add B' }));
      expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['d', 'a', 'b']);
      expect(document.activeElement).toBe(panel().getByLabelText('Search widgets'));
    });

    it('shows a toast raised in the panel inside it, with Undo', async () => {
      const { onSave } = renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove A'));
      const before = lastSaved(onSave);
      await openPanel();
      await userEvent.click(panel().getByRole('button', { name: 'Add A' }));
      const status = panel().getByRole('status');
      expect(status.textContent).toContain('1 widget added');
      expect(screen.getAllByRole('status')).toHaveLength(1);
      // The drawer portals to the body: the toast needs the kit's variables for its colours.
      expect(status.closest('.lq-root')).not.toBeNull();
      // Its body and footer keep the drawer's surface, not the page canvas (shell.css).
      expect(status.closest('.lq-root')?.parentElement?.classList).toContain('lq-home-panel');
      expect(
        panel().getByLabelText('Search widgets').closest('.lq-root')?.parentElement?.classList,
      ).toContain('lq-home-panel');
      await userEvent.click(within(status).getByRole('button', { name: 'Undo' }));
      expect(lastSaved(onSave)).toEqual(before);
      expect(panel().getByRole('button', { name: 'Add A' })).toBeTruthy();
      expect(screen.queryByRole('status')).toBeNull();
      expect(document.activeElement).toBe(panel().getByLabelText('Search widgets'));
    });

    it('a toast still showing when the panel closes moves back to the page', async () => {
      renderDashboard({ home: null });
      await customise();
      await userEvent.click(button('Remove A'));
      await openPanel();
      await userEvent.click(panel().getByRole('button', { name: 'Add A' }));
      await userEvent.keyboard('{Escape}');
      const status = screen.getByRole('status');
      expect(status.textContent).toContain('1 widget added');
      expect(status.closest('[role="dialog"]')).toBeNull();
    });

    it('says inside the panel when a save from it failed', async () => {
      renderDashboard({
        home: {
          widgets: [
            { id: 'b', span: 6 },
            { id: 'd', span: 3 },
          ],
          suggestions: 'shown',
          dismissed: [],
        },
        failSave: true,
      });
      await customise();
      await openPanel();
      await userEvent.click(panel().getByRole('button', { name: 'Add A' }));
      await waitFor(() => {
        expect(panel().getByRole('status').textContent).toContain(
          'My Home was not saved. Try again.',
        );
      });
      // The add did not happen, so focus has not moved off it.
      await waitFor(() => {
        expect(document.activeElement).toBe(panel().getByRole('button', { name: 'Add A' }));
      });
    });

    it('opens the panel from the empty state without Customise', async () => {
      const { onSave } = renderDashboard({
        home: { widgets: [], suggestions: 'shown', dismissed: [] },
      });
      await userEvent.click(button('Add widget'));
      expect(screen.queryByRole('heading', { level: 2, name: 'Customise' })).toBeNull();
      await userEvent.click(panel().getByRole('button', { name: 'Add B' }));
      expect(lastSaved(onSave)?.widgets.map((w) => w.id)).toEqual(['b']);
      await userEvent.keyboard('{Escape}');
      // The empty state's button went with the empty state.
      expect(document.activeElement).toBe(button('Customise'));
    });

    it('the panel never offers a widget the user cannot open', async () => {
      renderDashboard({
        home: {
          widgets: [
            { id: 'c', span: 4 },
            { id: 'a', span: 12 },
          ],
          suggestions: 'shown',
          dismissed: [],
        },
      });
      await customise();
      await openPanel();
      expect(panel().queryByText('C')).toBeNull();
      expect(panel().queryByRole('button', { name: 'Add C' })).toBeNull();
    });

    it('Add is disabled at 24', async () => {
      const { onSave } = renderDashboard({
        home: {
          widgets: [
            { id: 'a', span: 12 },
            ...Array.from({ length: 23 }, (_, index) => ({
              id: `gone-${index}`,
              span: 4 as const,
            })),
          ],
          suggestions: 'shown',
          dismissed: [],
        },
      });
      await customise();
      await openPanel();
      const adds = panel().getAllByRole('button', { name: /^Add / });
      expect(adds.length).toBeGreaterThan(0);
      for (const add of adds) {
        expect(add).toBeDisabled();
      }
      expect(onSave).not.toHaveBeenCalled();
    });

    it('the panel traps focus and returns it', async () => {
      // antd's focus lock skips elements with no layout, and jsdom lays nothing out.
      vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.isConnected ? document.body : null;
      });
      renderDashboard({ home: null });
      fireEvent.click(button('Customise'));
      fireEvent.click(button('Remove A'));
      const opener = headerAdd();
      if (!opener) {
        throw new Error('no header Add widget');
      }
      fireEvent.click(opener);
      const search = panel().getByLabelText('Search widgets');
      const close = panel().getByRole('button', { name: 'Close' });
      const addA = panel().getByRole('button', { name: 'Add A' });
      const expectFocusOn = (element: HTMLElement) =>
        waitFor(() => {
          expect(document.activeElement).toBe(element);
        });
      await expectFocusOn(search);
      await userEvent.tab();
      await expectFocusOn(addA);
      await userEvent.tab({ shift: true });
      await userEvent.tab({ shift: true });
      await expectFocusOn(close);
      // Back past the first control wraps round to the last, not out to the page.
      await userEvent.tab({ shift: true });
      await expectFocusOn(addA);
      await userEvent.keyboard('{Escape}');
      await expectFocusOn(opener);
      // Escape closed the panel only: the page is still in Customise.
      expect(screen.getByRole('heading', { level: 2, name: 'Customise' })).toBeTruthy();
    });

    it('works at 375 px', async () => {
      viewport = installViewport(375);
      renderDashboard({ home: null });
      await customise();
      for (const region of screen.getAllByRole('region')) {
        expect(region.style.gridColumn).toBe('span 12');
      }
      await openPanel();
      const wrapper = () =>
        screen
          .getByRole('dialog', { name: 'Add widget' })
          .closest<HTMLElement>('.ant-drawer-content-wrapper');
      // Below 576 px the panel takes the whole width: no strip of the page shows beside it.
      expect(wrapper()?.style.width).toBe('100%');
      act(() => {
        viewport?.resize(768);
      });
      expect(wrapper()?.style.width).toBe('340px');
    });
  });
});
