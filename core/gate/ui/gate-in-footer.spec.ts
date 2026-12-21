// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { GateInFooter } from './gate-in-footer';

afterEach(cleanup);

function renderFooter(onGateIn: () => void, scheme: 'light' | 'dark' = 'light', busy = false) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(GateInFooter, { busy, onGateIn }),
    }),
  );
}

/** The text of the line a control points to with `aria-describedby`. */
function describedBy(control: HTMLElement): string | null {
  const id = control.getAttribute('aria-describedby');
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}

describe('gate-in footer', () => {
  it('#726 TC8 turns Reject vehicle off and describes it by its visible reason', () => {
    renderFooter(vi.fn());
    const reject = screen.getByRole('button', { name: 'Reject vehicle' });
    expect(reject.hasAttribute('disabled')).toBe(true);
    expect(describedBy(reject)).toBe('Rejecting a vehicle cannot be recorded yet.');
  });

  it('#726 TC8 turns Assign dock off with one option and describes it by its visible reason', () => {
    renderFooter(vi.fn());
    const dock = screen.getByRole('combobox', { name: 'Assign dock' });
    expect(dock.hasAttribute('disabled')).toBe(true);
    expect(describedBy(dock)).toBe('Docks are not set up yet, so none can be assigned.');
    expect(screen.getByText('No docks set up')).not.toBeNull();
  });

  it('#726 TC8 calls Gate in once, and not while busy', () => {
    const onGateIn = vi.fn();
    const { unmount } = renderFooter(onGateIn);
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));
    expect(onGateIn).toHaveBeenCalledTimes(1);
    unmount();
    renderFooter(onGateIn, 'light', true);
    expect(screen.getByRole('button', { name: 'Gate in' }).hasAttribute('disabled')).toBe(true);
  });

  it.each(['light', 'dark'] as const)('#726 TC10 has no axe violations in %s', async (scheme) => {
    const { container } = renderFooter(vi.fn(), scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });

  it('KIT-14 TC4 the gate footer uses the kit split bar, a compact dock select and a danger reason for Reject', () => {
    const { container } = renderFooter(vi.fn());
    const bar = container.querySelector('.lq-sticky-actions-split');
    expect(bar).not.toBeNull();
    expect(bar?.hasAttribute('style')).toBe(false);
    const slots = bar?.querySelectorAll(':scope > .lq-action-bar-slot') ?? [];
    expect(slots).toHaveLength(2);
    const reject = screen.getByRole('button', { name: 'Reject vehicle' });
    const dock = screen.getByRole('combobox', { name: 'Assign dock' });
    expect(slots[0]?.contains(reject)).toBe(true);
    expect(slots[1]?.contains(dock)).toBe(true);
    expect(slots[1]?.contains(screen.getByRole('button', { name: 'Gate in' }))).toBe(true);
    expect(dock.closest<HTMLElement>('[style*="width"]')?.style.width).toBe('200px');
    expect(reject.closest('.lq-disabled-reason-danger')).not.toBeNull();
    expect(describedBy(reject)).toBe('Rejecting a vehicle cannot be recorded yet.');
  });
});
