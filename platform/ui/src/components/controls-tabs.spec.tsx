import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { Tabs } from './controls';

afterEach(cleanup);

const items = [
  { key: 'a', label: 'Alpha' },
  { key: 'b', label: 'Beta' },
];

const drawTabs = (label: string, scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <Tabs aria-label={label} active="a" items={items} onChange={() => undefined} />
    </UiKitProvider>,
  );

describe('kit tabs', () => {
  it.each(['light', 'dark'] as const)('KIT-TABS TC1 names the tablist in %s', (scheme) => {
    drawTabs('View', scheme);
    expect(screen.getByRole('tablist', { name: 'View' })).toContainElement(
      screen.getByRole('tab', { name: 'Alpha' }),
    );
  });

  it('KIT-TABS TC2 keeps the label off the role-less root', () => {
    const { container } = drawTabs('View');
    const labelled = container.querySelectorAll('[aria-label="View"]');
    expect(labelled).toHaveLength(1);
    expect(labelled[0]).toHaveAttribute('role', 'tablist');
  });

  it('KIT-TABS TC3 renames the tablist when the label changes', () => {
    const { rerender } = drawTabs('View');
    rerender(
      <UiKitProvider colorScheme="light">
        <Tabs aria-label="Status" active="a" items={items} onChange={() => undefined} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('tablist', { name: 'Status' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'View' })).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'KIT-TABS TC4 has no axe violations in %s',
    async (scheme) => {
      const { container } = drawTabs('View', scheme);
      const results = await axe.run(container, { resultTypes: ['violations', 'incomplete'] });
      expect(results.violations).toEqual([]);
      // The old label sat on a role-less div, which axe reports as incomplete, not a violation.
      expect(results.incomplete.map((rule) => rule.id)).not.toContain('aria-prohibited-attr');
    },
  );
});

const REASON = 'Approvals are not open yet.';

const mixedItems = [
  { key: 'open', label: 'All open', disabledReason: REASON },
  { key: 'mine', label: 'Needs my approval' },
  { key: 'done', label: 'Done' },
];

const drawMixed = (onChange: (key: string) => void = () => undefined) =>
  render(
    <UiKitProvider colorScheme="light">
      <Tabs aria-label="View" active="done" items={mixedItems} onChange={onChange} />
    </UiKitProvider>,
  );

const pressKey = (element: Element, code: string) => fireEvent.keyDown(element, { code });

describe('kit tabs turned off', () => {
  it('#2500 TC1 turns off the tab with a reason and describes it by the reason', () => {
    drawMixed();
    const off = screen.getByRole('tab', { name: 'All open' });
    expect(off).toHaveAttribute('aria-disabled', 'true');
    expect(off).toHaveAccessibleDescription(REASON);
    expect(screen.getByRole('tab', { name: 'Done' })).not.toHaveAttribute('aria-describedby');
  });

  it.each([
    { way: 'hover', reach: (tab: Element) => userEvent.hover(tab) },
    { way: 'focus', reach: (tab: Element) => fireEvent.focus(tab) },
  ])('#2500 TC1 shows the reason on $way', async ({ reach }) => {
    drawMixed();
    const off = screen.getByRole('tab', { name: 'All open' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(off).toHaveAttribute('tabindex', '0');
    await reach(off);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(REASON);
  });

  it('#2500 TC1 takes the reason away when the tab is turned on again', () => {
    const { rerender } = drawMixed();
    rerender(
      <UiKitProvider colorScheme="light">
        <Tabs
          aria-label="View"
          active="done"
          items={mixedItems.map(({ key, label }) => ({ key, label }))}
          onChange={() => undefined}
        />
      </UiKitProvider>,
    );
    const on = screen.getByRole('tab', { name: 'All open' });
    expect(on).not.toHaveAttribute('aria-describedby');
    expect(on).toHaveAttribute('tabindex', '-1');
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it('#2500 TC2 keeps the chosen tab when a turned-off tab is clicked or pressed', () => {
    const onChange = vi.fn();
    drawMixed(onChange);
    const off = screen.getByRole('tab', { name: 'All open' });
    fireEvent.click(off);
    fireEvent.focus(off);
    pressKey(off, 'Enter');
    pressKey(off, 'Space');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Done' })).toHaveAttribute('aria-selected', 'true');
  });

  it('#2500 TC2 passes over a turned-off tab with the arrow keys', () => {
    const onChange = vi.fn();
    drawMixed(onChange);
    const done = screen.getByRole('tab', { name: 'Done' });
    fireEvent.focus(done);
    // From the last tab the arrow wraps to the first, which is turned off, so it reaches the second.
    pressKey(done, 'ArrowRight');
    const mine = screen.getByRole('tab', { name: /Needs my approval/ });
    expect(mine).toHaveFocus();
    pressKey(mine, 'Enter');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('mine');
  });

  it('#2500 TC2 moves to the next enabled tab with the arrow keys from a turned-off tab', () => {
    render(
      <UiKitProvider colorScheme="light">
        <Tabs
          aria-label="View"
          active="a"
          items={[
            { key: 'a', label: 'Alpha' },
            { key: 'b', label: 'Beta', disabledReason: REASON },
            { key: 'c', label: 'Gamma' },
          ]}
          onChange={() => undefined}
        />
      </UiKitProvider>,
    );
    const off = screen.getByRole('tab', { name: 'Beta' });

    fireEvent.focus(off);
    pressKey(off, 'ArrowRight');
    expect(screen.getByRole('tab', { name: /Gamma/ })).toHaveFocus();

    fireEvent.focus(off);
    pressKey(off, 'ArrowLeft');
    expect(screen.getByRole('tab', { name: /Alpha/ })).toHaveFocus();
  });

  it('#2500 TC3 leaves a strip with no reasons as before', async () => {
    const onChange = vi.fn();
    render(
      <UiKitProvider colorScheme="light">
        <Tabs aria-label="View" active="a" items={items} onChange={onChange} />
      </UiKitProvider>,
    );
    const selected = screen.getByRole('tab', { name: 'Alpha' });
    const idle = screen.getByRole('tab', { name: 'Beta' });
    for (const tab of [selected, idle]) {
      expect(tab).not.toHaveAttribute('aria-disabled', 'true');
      expect(tab).not.toHaveAttribute('aria-describedby');
    }
    expect(selected).toHaveAttribute('tabindex', '0');
    expect(idle).toHaveAttribute('tabindex', '-1');

    await userEvent.hover(idle);
    // Longer than antd waits before it opens a tooltip.
    await expect(screen.findByRole('tooltip', {}, { timeout: 300 })).rejects.toThrow();

    await userEvent.click(idle);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('#2500 TC4 has no axe violations with one tab turned off', async () => {
    const { container } = drawMixed();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
