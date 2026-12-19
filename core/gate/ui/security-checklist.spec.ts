// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { checksPayload, SecurityChecklist, type ChecksDraft } from './security-checklist';

afterEach(cleanup);

function renderChecklist(
  ticked: ChecksDraft,
  onChange: (next: ChecksDraft) => void,
  scheme: 'light' | 'dark' = 'light',
) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(SecurityChecklist, { ticked, onChange }),
    }),
  );
}

describe('security checklist', () => {
  it('#728 TC1 answers every key once the checklist was touched, an unticked row as not passed', () => {
    const ticked = new Set(['seal_intact', 'documents_present', 'vehicle_clean'] as const);
    expect(checksPayload(ticked)).toEqual([
      { key: 'seal_intact', passed: true },
      { key: 'documents_present', passed: true },
      { key: 'vehicle_clean', passed: true },
      { key: 'driver_ready', passed: false },
    ]);
  });

  it('#728 TC2 answers nothing while the checklist is untouched', () => {
    expect(checksPayload(null)).toEqual([]);
  });

  it('#728 lists the four checks in the mockup order, unticked at first', () => {
    renderChecklist(null, vi.fn());
    const names = screen
      .getAllByRole('checkbox')
      .map((box) => box.getAttribute('aria-label') ?? box.closest('label')?.textContent);
    expect(names).toEqual([
      'Seal intact and number matches',
      'Invoice, packing list and transport document present',
      'Vehicle clean, no water damage visible',
      'Driver PPE and gate pass issued',
    ]);
    expect(
      screen
        .getAllByRole('checkbox')
        .every((box) => !(box instanceof HTMLInputElement && box.checked)),
    ).toBe(true);
  });

  it('#728 reports a ticked row with the rows ticked before', () => {
    const onChange = vi.fn();
    renderChecklist(new Set(['seal_intact']), onChange);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Driver PPE and gate pass issued' }));
    expect(onChange).toHaveBeenCalledWith(new Set(['seal_intact', 'driver_ready']));
  });

  it.each(['light', 'dark'] as const)('#728 TC7 has no axe violations in %s', async (scheme) => {
    const { container } = renderChecklist(new Set(['seal_intact']), vi.fn(), scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
