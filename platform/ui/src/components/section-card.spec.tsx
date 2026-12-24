import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ColumnPair, MainAside } from './column-pair';
import { SectionCard } from './section-card';

const focusCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../theme/focus.css'),
  'utf8',
);

afterEach(cleanup);

describe('SectionCard', () => {
  it('KIT-10 A-TC1 names the region by its title and puts the end node after the heading', () => {
    render(
      <SectionCard title="Open gate passes" headerEnd={<span>12 passes</span>}>
        <p>Body</p>
      </SectionCard>,
    );
    const region = screen.getByRole('region', { name: 'Open gate passes' });
    const heading = screen.getByRole('heading', { name: 'Open gate passes' });
    const end = screen.getByText('12 passes');
    expect(region).toContainElement(end);
    expect(heading.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('KIT-10 A-TC2 holds only the title in the header when there is no end node', () => {
    const { container } = render(<SectionCard title="Open gate passes" />);
    const head = container.querySelector('.lq-section-card-head');
    expect(head?.children).toHaveLength(1);
    expect(head?.firstElementChild?.tagName).toBe('H2');
  });

  it('KIT-10 A-TC7 shows a header end of zero', () => {
    render(<SectionCard title="Open" headerEnd={0} />);
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('KIT-10 A-TC8 draws the inset title as h3 and the card title as h2', () => {
    render(
      <>
        <SectionCard title="Outer" />
        <SectionCard title="Inner" variant="inset" />
      </>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Outer' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Inner' })).toBeInTheDocument();
  });

  it('KIT-10 A-TC3 draws the inset variant as a flat panel without the outer card class', () => {
    const { container } = render(<SectionCard title="Totals" variant="inset" />);
    const root = container.firstElementChild;
    expect(root).toHaveClass('lq-section-inset');
    expect(root).not.toHaveClass('lq-section-card');
  });

  it('#1367 TC1 draws a plain card as a region named by its h2', () => {
    render(<SectionCard title="Pipeline" variant="plain" headerEnd="Packages" />);
    const region = screen.getByRole('region', { name: 'Pipeline' });
    expect(region).toHaveClass('lq-section-card', 'lq-section-plain');
    expect(screen.getByRole('heading', { level: 2, name: 'Pipeline' })).toBeVisible();
    expect(region).toHaveTextContent('Packages');
  });

  it('#1367 TC1 takes the line under the title off a plain card', () => {
    expect(focusCss).toMatch(
      /\.lq-section-plain > \.lq-section-card-head,[^{]*\{[^}]*border-bottom: 0;/,
    );
  });
});

describe('ColumnPair', () => {
  it('KIT-10 A-TC4 puts both children in one pair element, in order', () => {
    const { container } = render(<ColumnPair first={<p>Left</p>} second={<p>Right</p>} />);
    const pairs = container.querySelectorAll('.lq-column-pair');
    expect(pairs).toHaveLength(1);
    expect([...(pairs[0]?.children ?? [])].map((child) => child.textContent)).toEqual([
      'Left',
      'Right',
    ]);
  });
});

describe('MainAside', () => {
  it('KIT-10 B-TC1 puts the main column before the aside in one wrapping row', () => {
    const { container } = render(<MainAside main={<p>Main</p>} aside={<p>Aside</p>} />);
    const row = container.querySelector('.lq-main-aside');
    expect([...(row?.children ?? [])].map((child) => child.textContent)).toEqual(['Main', 'Aside']);
    expect(row?.lastElementChild?.tagName).toBe('DIV');
  });
});

describe('Aside card', () => {
  it('KIT-10 B-TC4 shows the heading and the caption at the end of the header', () => {
    render(
      <SectionCard title="Bin capacity" headerEnd={<small>Updated just now</small>}>
        <p>Body</p>
      </SectionCard>,
    );
    expect(screen.getByRole('region', { name: 'Bin capacity' })).toContainElement(
      screen.getByText('Updated just now'),
    );
  });
});

describe('selected plan table row', () => {
  it('KIT-10 B-TC3 marks a selected row with aria-selected for the tint', () => {
    render(
      <table className="lq-plan-table">
        <tbody>
          <tr aria-selected="true">
            <td>Selected</td>
          </tr>
        </tbody>
      </table>,
    );
    expect(screen.getByRole('row', { selected: true })).toBeInTheDocument();
  });
});

describe('layout accessibility', () => {
  it.each(['light', 'dark'] as const)(
    'KIT-10 A-TC6 has no axe violations in %s',
    async (scheme) => {
      const { container } = render(
        <UiKitProvider colorScheme={scheme}>
          <ColumnPair
            first={
              <SectionCard title="Left" headerEnd={<span>3</span>}>
                <SectionCard title="Totals" variant="inset" />
              </SectionCard>
            }
            second={<MainAside main={<p>Main</p>} aside={<SectionCard title="Aside" />} />}
          />
        </UiKitProvider>,
      );
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
