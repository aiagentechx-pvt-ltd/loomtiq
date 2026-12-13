import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { RecordHistory, type RecordHistoryRow } from './record-history';

afterEach(cleanup);

const row = (id: string, changeSetId: string, fieldName: string): RecordHistoryRow => ({
  id,
  changeSetId,
  occurredAt: '2026-12-01T20:00:00.000000Z',
  actorLabel: 'Asha',
  fieldName,
  before: 'old',
  after: 'new',
});

const describeField = (fieldName: string) => ({
  label: fieldName === 'owner_id' ? 'Owner' : fieldName,
  hidesValues: fieldName === 'owner_id',
});

function renderPanel(
  load: () => Promise<{ rows: RecordHistoryRow[]; nextPageToken: string | null }>,
) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <RecordHistory load={load} describeField={describeField} />
    </UiKitProvider>,
  );
}

describe('RecordHistory', () => {
  it('INS-K01 TC1 shows when and who once per change, in the branch time zone', async () => {
    renderPanel(() =>
      Promise.resolve({
        rows: [
          row('1', 'c1', 'status'),
          row('2', 'c1', 'note'),
          row('3', 'c2', 'status'),
          row('4', 'c2', 'note'),
        ],
        nextPageToken: null,
      }),
    );

    const table = await screen.findByRole('table', { name: 'History' });
    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(4);
    expect(within(table).getAllByText('Asha')).toHaveLength(2);
    expect(within(bodyRows[0] as HTMLElement).getAllByRole('cell')[0]).toHaveTextContent(
      /2 Dec 2026.*01:30/,
    );
    expect(within(bodyRows[1] as HTMLElement).getAllByRole('cell')[0]).toBeEmptyDOMElement();
  });

  it('INS-K01 TC2 leaves From blank and says Changed for a field that hides its values', async () => {
    renderPanel(() => Promise.resolve({ rows: [row('1', 'c1', 'owner_id')], nextPageToken: null }));

    const table = await screen.findByRole('table', { name: 'History' });
    const cells = within(within(table).getAllByRole('row')[1] as HTMLElement).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent('Owner');
    expect(cells[3]).toBeEmptyDOMElement();
    expect(cells[4]).toHaveTextContent('Changed');
  });

  it('INS-K01 TC3 shows the empty state, and the error state whose Retry loads again', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ rows: [], nextPageToken: null });
    renderPanel(load);

    expect(await screen.findByText('The history could not be loaded.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No changes are recorded yet.')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('INS-K01 TC4 loads the next page with its token and adds the rows below', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({ rows: [row('1', 'c1', 'status')], nextPageToken: 't1' })
      .mockResolvedValueOnce({ rows: [row('2', 'c2', 'note')], nextPageToken: null });
    renderPanel(load);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3));
    expect(load).toHaveBeenLastCalledWith('t1');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});
