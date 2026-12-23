import { screen, within } from '@testing-library/react';
import { expect } from 'vitest';

/** The named table has the kit's look in its scroll region, and only these columns stand at the end. */
export async function expectKitTable(name: string, numberHeadings: readonly string[]) {
  const table = await screen.findByRole('table', { name });
  expect(table).toHaveClass('lq-plan-table');
  expect(within(screen.getByRole('region', { name })).getByRole('table')).toBe(table);

  const headings = within(table).getAllByRole('columnheader');
  const isAtTheEnd = (cell: Element) => cell.classList.contains('lq-qty');
  expect(headings.filter(isAtTheEnd).map((heading) => heading.textContent)).toEqual(numberHeadings);
  const [firstRow] = within(table).getAllByRole('row').slice(1);
  const cells = [...(firstRow?.children ?? [])];
  expect(cells.map(isAtTheEnd)).toEqual(headings.map(isAtTheEnd));
}
