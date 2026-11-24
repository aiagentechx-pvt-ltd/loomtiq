import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { TicketsBody, type TicketRow } from './tickets';

afterEach(cleanup);

const now = '2026-11-24T06:30:00.000Z';
const tickets: TicketRow[] = [
  { id: 't2', number: 'TKT26/1001/43', status: 'in-progress', updatedAt: '2026-11-24T04:22:00Z' },
  { id: 't1', number: 'TKT26/1001/42', status: 'resolved', updatedAt: '2026-11-23T04:22:00Z' },
  { id: 't0', number: 'TKT26/1001/7', status: 'on-hold', updatedAt: '2026-11-02T04:22:00Z' },
];

function show(rows: readonly TicketRow[] | undefined) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <TicketsBody tickets={rows} now={now} />
    </UiKitProvider>,
  );
}

describe('TicketsBody', () => {
  it('lists each ticket with its number, status and when it last changed', () => {
    show(tickets);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'TKT26/1001/43 In progress 09:52',
      'TKT26/1001/42 Resolved Mon',
      'TKT26/1001/7 Another status 2 Nov',
    ]);
    expect(within(rows[0] as HTMLElement).queryByRole('link')).toBeNull();
  });

  it('says "No tickets" with none', () => {
    show([]);
    expect(screen.getByText('No tickets')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('draws no ticket and no empty line while reading', () => {
    show(undefined);
    expect(screen.queryByText('No tickets')).toBeNull();
    expect(screen.queryByText(/TKT/)).toBeNull();
  });
});
