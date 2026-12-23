import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../../i18n/en';
import { installViewport } from '../../../test/viewport';
import { ShellFrame } from '../../shell-frame';
import { LayoutProvider, useLayout } from '../layout-provider';
import { LayoutScreen } from './layout-screen';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

function setup() {
  const ref: { api?: ReturnType<typeof useLayout> } = {};
  function Probe() {
    ref.api = useLayout();
    return null;
  }
  render(
    <LayoutProvider storage={memoryStorage()}>
      <LayoutScreen />
      <Probe />
    </LayoutProvider>,
  );
  return {
    config: () => ref.api?.config,
    api: () => ref.api as ReturnType<typeof useLayout>,
    // No pause between key presses and clicks: each pause is a timer a loaded machine can stretch.
    user: userEvent.setup({ delay: null }),
  };
}

// The first render of the kit is slow. Pay for it as the file loads, so neither a test's
// timeout nor a hook's carries it.
setup();
cleanup();

// Reduced motion lets antd remove a closed toast at once, which jsdom could not animate.
const originalMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

const toastOf = async (text: string) =>
  (await screen.findByText(text)).closest('[role="status"]') as HTMLElement;

// Naming a control by role reads the style of every candidate on this large page, which is a third of
// a test's time. The first test finds each control by role; these find it by its label text.
const buttonOf = (label: string) => screen.queryByText(label)?.closest('button') ?? null;
const undoButton = () => buttonOf(en['shell.layout.undo']);
const saveButton = () => buttonOf(en['shell.layout.save']) as HTMLElement;
const resetButton = () => buttonOf(en['shell.layout.reset']) as HTMLElement;

const pickDensity = (user: ReturnType<typeof userEvent.setup>, option: string) =>
  user.click(
    screen
      .getByLabelText(option, { selector: 'input[type="radio"]' })
      .closest('label') as HTMLElement,
  );
const comfortable = (user: ReturnType<typeof userEvent.setup>) =>
  pickDensity(user, en['shell.layout.density.comfortable']);
const status = () => screen.getAllByRole('status')[0] as HTMLElement;

describe('LayoutScreen', () => {
  it('renders the title and its actions, with Save disabled until something changes', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en['shell.layout.title']);
    expect(screen.getByRole('button', { name: en['shell.layout.save'] })).toBeDisabled();
    expect(screen.getByRole('button', { name: en['shell.layout.reset'] })).toBeEnabled();
    expect(
      screen.getByRole('radiogroup', { name: new RegExp(`${en['shell.layout.group.density']}$`) }),
    ).toBeInTheDocument();
    expect(status()).toBeEmptyDOMElement();
  });

  it('shows "Not saved" as text in a status region once a control changes', async () => {
    const { user } = setup();
    await comfortable(user);
    expect(status()).toHaveTextContent(en['shell.layout.notSaved']);
    expect(saveButton()).toBeEnabled();
  });

  it('saves the draft, clears "Not saved", and shows a polite status toast with Undo', async () => {
    const { user, config } = setup();
    await comfortable(user);
    await user.click(saveButton());
    expect(config()?.density).toBe('comfortable');
    expect(status()).toBeEmptyDOMElement();
    expect(saveButton()).toBeDisabled();
    const toast = await toastOf(en['shell.layout.saved']);
    expect(toast).toHaveAttribute('role', 'status');
    expect(
      within(toast).getByRole('button', { name: en['shell.layout.undo'] }),
    ).toBeInTheDocument();
  });

  it('opens the toast at the bottom, clear of Reset, Save and the header', async () => {
    const { user } = setup();
    await comfortable(user);
    await user.click(saveButton());
    const toast = await toastOf(en['shell.layout.saved']);
    const list = toast.closest('.ant-notification') as HTMLElement;
    expect(list).toHaveClass('ant-notification-bottom');
    expect(list).not.toHaveClass('ant-notification-topRight');
  });

  it('moves focus to Reset when Save disables, and Undo is the next tab stop', async () => {
    const { user } = setup();
    await comfortable(user);
    await user.click(saveButton());
    expect(resetButton()).toHaveFocus();
    await toastOf(en['shell.layout.saved']);
    await user.tab();
    expect(screen.getByRole('button', { name: en['shell.layout.undo'] })).toHaveFocus();
  });

  it('keeps focus on Reset after Reset', async () => {
    const { user } = setup();
    await user.click(resetButton());
    expect(resetButton()).toHaveFocus();
  });

  it('undoes a save with Enter on Undo, which closes the toast', async () => {
    const { user, config } = setup();
    await comfortable(user);
    await user.click(saveButton());
    await toastOf(en['shell.layout.saved']);
    await user.tab();
    await user.keyboard('{Enter}');
    expect(config()?.density).toBe('compact');
    await waitFor(() => expect(undoButton()).toBeNull());
  });

  it('resets, announces it, and undoes the reset', async () => {
    const { user, config, api } = setup();
    act(() => api().update({ density: 'comfortable' }));
    await user.click(resetButton());
    expect(config()?.density).toBe('compact');
    const toast = await toastOf(en['shell.layout.resetDone']);
    await user.click(within(toast).getByRole('button', { name: en['shell.layout.undo'] }));
    expect(config()?.density).toBe('comfortable');
  });

  it('closes the toast when the draft changes after it was shown', async () => {
    const { user } = setup();
    await comfortable(user);
    await user.click(saveButton());
    await toastOf(en['shell.layout.saved']);
    await pickDensity(user, en['shell.layout.density.spacious']);
    await waitFor(() => expect(undoButton()).toBeNull());
  });

  it('keeps the toast through a change to the shell view, not the layout screen', async () => {
    const { user, api } = setup();
    await comfortable(user);
    await user.click(saveButton());
    await toastOf(en['shell.layout.saved']);
    act(() => api().update({ collapsed: true }));
    expect(undoButton()).toBeInTheDocument();
  });

  it('keeps the toast for at least 9.5 seconds and then closes it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user } = setup();
      await comfortable(user);
      await user.click(saveButton());
      await toastOf(en['shell.layout.saved']);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9_500);
      });
      expect(undoButton()).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_500);
      });
      await waitFor(() => expect(undoButton()).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves on Ctrl+S when dirty, and always stops the browser save dialog', async () => {
    const { user, config } = setup();
    const clean = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
    act(() => void window.dispatchEvent(clean));
    expect(clean.defaultPrevented).toBe(true);
    expect(undoButton()).toBeNull();

    await comfortable(user);
    const dirty = new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true });
    act(() => void window.dispatchEvent(dirty));
    expect(dirty.defaultPrevented).toBe(true);
    expect(config()?.density).toBe('comfortable');
    expect(await toastOf(en['shell.layout.saved'])).toBeInTheDocument();
  });

  it('names both save shortcuts on the Save button', () => {
    setup();
    expect(saveButton()).toHaveAttribute('aria-keyshortcuts', 'Control+S Meta+S');
  });

  it('describes the preview from the draft and switches its screen', async () => {
    const { user } = setup();
    expect(screen.getByRole('img', { name: /^Preview: / })).toHaveAccessibleName(
      'Preview: Fly-out layout, Teal top bar, Teal rail, Light theme, Compact density',
    );
    await comfortable(user);
    expect(screen.getByRole('img', { name: /Comfortable density$/ })).toBeInTheDocument();

    const picture = () => screen.getByRole('img', { name: /^Preview: / });
    expect(within(picture()).queryByText(en['shell.layout.sample.form.title'])).toBeNull();
    await user.click(
      within(screen.getByRole('radiogroup', { name: en['shell.layout.preview'] }))
        .getByRole('radio', { name: en['shell.layout.preview.form'] })
        .closest('label') as HTMLElement,
    );
    expect(within(picture()).getByText(en['shell.layout.sample.form.title'])).toBeInTheDocument();
  });

  it('keeps its headings in order: one h1, then only h2s', () => {
    setup();
    // The preview is a picture for assistive technology, so its sample page is not counted.
    const picture = screen.getByRole('img', { name: /^Preview: / });
    const levels = screen
      .getAllByRole('heading')
      .filter((heading) => !picture.contains(heading))
      .map((heading) => Number(heading.tagName.slice(1)));
    expect(levels[0]).toBe(1);
    expect(levels.slice(1).length).toBeGreaterThan(1);
    expect(levels.slice(1).every((level) => level === 2)).toBe(true);
  });

  it('shows the sample dates as DD/MM/YYYY', async () => {
    const { user } = setup();
    await user.click(
      within(screen.getByRole('radiogroup', { name: en['shell.layout.preview'] }))
        .getByRole('radio', { name: en['shell.layout.preview.list'] })
        .closest('label') as HTMLElement,
    );
    const text = screen.getByRole('img', { name: /^Preview: / }).textContent ?? '';
    expect(text).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('presents My Home first in the preview choice', () => {
    setup();
    const radios = within(
      screen.getByRole('radiogroup', { name: en['shell.layout.preview'] }),
    ).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('value'))).toEqual(['home', 'list', 'form']);
    expect(radios[0]).toBeChecked();
  });
});

describe('LayoutScreen inside the shell', () => {
  function InShell() {
    const api = useLayout();
    return (
      <ShellFrame
        config={api.config}
        navigation={[]}
        selectedKey=""
        onNavigate={() => undefined}
        onConfigChange={api.update}
      >
        <LayoutScreen />
      </ShellFrame>
    );
  }

  it('has the "Not saved" status mounted and empty before a change, then announces it', async () => {
    const viewport = installViewport(1400);
    try {
      const user = userEvent.setup({ delay: null });
      render(
        <LayoutProvider storage={memoryStorage()}>
          <InShell />
        </LayoutProvider>,
      );
      const header = document.querySelector('[data-slot="shell-header"]') as HTMLElement;
      const region = within(header).getByRole('status');
      expect(region).toBeEmptyDOMElement();
      await comfortable(user);
      expect(within(header).getByRole('status')).toBe(region);
      expect(region).toHaveTextContent(en['shell.layout.notSaved']);
    } finally {
      viewport.restore();
    }
  });
});
