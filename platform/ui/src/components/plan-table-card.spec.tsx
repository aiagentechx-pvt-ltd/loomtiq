import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { PlanTableCard } from './patterns';

afterEach(cleanup);

function renderCard(scheme: 'light' | 'dark', props: { toolbar?: boolean; footer?: boolean }) {
  return render(
    <UiKitProvider colorScheme={scheme}>
      <PlanTableCard
        label="Stock on hand"
        toolbar={props.toolbar ? <input aria-label="Search stock" /> : undefined}
        footer={props.footer ? <button type="button">Load more</button> : undefined}
      >
        <table className="lq-plan-table">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Quantity</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Item A</th>
              <td>12.5 units</td>
            </tr>
          </tbody>
        </table>
      </PlanTableCard>
    </UiKitProvider>,
  );
}

describe('PlanTableCard', () => {
  it('SP-T02 TC4 shows the filters, the table and the load more button in that order inside one card', () => {
    const { container } = renderCard('light', { toolbar: true, footer: true });
    const card = container.querySelector('.lq-list-card');
    expect(card).not.toBeNull();
    const parts = [...(card?.children ?? [])].map((part) => part.className);
    expect(parts).toEqual(['lq-card-toolbar', 'lq-plan-table-scroll', 'lq-card-footer']);
    expect(card?.querySelector('.lq-plan-table-scroll .lq-plan-table')).not.toBeNull();
  });

  it('SP-T02 TC4 draws no filter or footer area when the screen gives none', () => {
    const { container } = renderCard('light', {});
    expect(container.querySelector('.lq-card-toolbar')).toBeNull();
    expect(container.querySelector('.lq-card-footer')).toBeNull();
  });

  it('SP-T02 TC5 names the scrolling table region and lets the keyboard reach it', () => {
    renderCard('light', {});
    const region = screen.getByRole('region', { name: 'Stock on hand' });
    expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('#792 TC1 a single-line plan table keeps its cells on one line in a named, focusable region', async () => {
    const { container, rerender } = render(
      <UiKitProvider colorScheme="light">
        <PlanTableCard label="Inbound" cells="single-line">
          <table className="lq-plan-table" />
        </PlanTableCard>
      </UiKitProvider>,
    );
    const region = screen.getByRole('region', { name: 'Inbound' });
    expect(region.classList.contains('lq-plan-table-scroll-single-line')).toBe(true);
    expect(region.getAttribute('tabindex')).toBe('0');
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
    rerender(
      <UiKitProvider colorScheme="light">
        <PlanTableCard label="Inbound">
          <table className="lq-plan-table" />
        </PlanTableCard>
      </UiKitProvider>,
    );
    expect(container.querySelector('.lq-plan-table-scroll-single-line')).toBeNull();
  });

  it.each(['light', 'dark'] as const)('SP-T02 TC5 has no axe violations in %s', async (scheme) => {
    const { container } = renderCard(scheme, { toolbar: true, footer: true });
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  it('#1367 TC6 marks the table as compact only when asked', () => {
    const region = () => screen.getByRole('region', { name: 'Stock on hand' });
    renderCard('light', {});
    expect(region()).not.toHaveAttribute('data-rows');
    cleanup();
    render(<PlanTableCard label="Stock on hand" rows="compact" />);
    expect(region()).toHaveAttribute('data-rows', 'compact');
  });
});
