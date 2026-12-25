import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InventoryCommandFailure,
  IssueScreen,
  MemoryMaterialRequestApi,
  materialRequestSample,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const request = materialRequestSample.requests[0];
const requestWithHistory = materialRequestSample.requests[1];
const allocateCommandId = '0199b2a0-7c31-7abc-8def-990000000001';

/** MR-1 with both of its lines held: 10 m of item A and 2 PCE of item B. */
async function allocatedApi(): Promise<MaterialRequestApi> {
  const api = new MemoryMaterialRequestApi();
  await api.allocate({
    commandId: allocateCommandId,
    businessDate: '2026-12-11',
    requestLineIds: request.lines.map((line) => line.lineId),
  });
  return api;
}

function renderIssue(
  api: MaterialRequestApi,
  canIssue = true,
  materialRequestId = request.materialRequestId,
) {
  return render(
    <UiKitProvider>
      <IssueScreen
        api={api}
        materialRequestId={materialRequestId}
        canIssue={canIssue}
        boardHref="/allocation"
        stockHref="/stock"
      />
    </UiKitProvider>,
  );
}

async function lineRow(item: string) {
  const table = await screen.findByRole('table', { name: 'Stock held for this request' });
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes(item));
  if (!row) {
    throw new Error(`No issue line holds ${item}.`);
  }
  return row;
}

const confirmButton = () => screen.getByRole('button', { name: /Confirm issue/ });

function refusal(code: string) {
  return new InventoryCommandFailure({ code, message: 'Server words.' });
}

describe('IssueScreen', () => {
  it('MRI-T17 TC1 shows the request and each held line with its exact quantity', async () => {
    renderIssue(await allocatedApi());

    const itemA = await lineRow('ITEM-A');
    expect(within(itemA).getByText('BIN-1')).toBeInTheDocument();
    expect(within(itemA).getByText('10 m')).toBeInTheDocument();
    expect(within(itemA).getByRole('textbox')).toHaveValue('10');
    const itemB = await lineRow('ITEM-B');
    expect(within(itemB).getByText('2 PCE')).toBeInTheDocument();
    expect(within(itemB).getByRole('textbox')).toHaveValue('2');
    expect(screen.getByText('MR-1')).toBeInTheDocument();
    expect(screen.getByText('ORD-1')).toBeInTheDocument();
    expect(screen.getByText('14 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('PRD-1')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
  });

  it('MRI-T17 TC2 shows an inline error and keeps confirm off for a quantity above the held one or not a number', async () => {
    renderIssue(await allocatedApi());
    const itemA = await lineRow('ITEM-A');
    await userEvent.click(within(itemA).getByRole('checkbox'));
    expect(confirmButton()).toBeEnabled();

    const box = within(itemA).getByRole('textbox');
    await userEvent.clear(box);
    await userEvent.type(box, '10.5');
    expect(
      within(itemA).getByText('This is more than is held. The most you can issue is 10 m.'),
    ).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();

    await userEvent.clear(box);
    await userEvent.type(box, 'abc');
    expect(within(itemA).getByText('Type a number above zero.')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();

    await userEvent.clear(box);
    await userEvent.type(box, '4.5');
    expect(within(itemA).queryByRole('alert')).toBeNull();
    expect(confirmButton()).toBeEnabled();
  });

  it('MRI-T17 TC3 sends one command with one id, reuses it on retry and then shows the links', async () => {
    const api = await allocatedApi();
    const issue = vi.spyOn(api, 'issue');
    issue.mockRejectedValueOnce(new Error('offline'));
    renderIssue(api);

    const itemA = await lineRow('ITEM-A');
    await userEvent.click(within(itemA).getByRole('checkbox'));
    await userEvent.click(within(await lineRow('ITEM-B')).getByRole('checkbox'));
    const box = within(itemA).getByRole('textbox');
    await userEvent.clear(box);
    await userEvent.type(box, '6');

    await userEvent.click(confirmButton());
    expect(
      await screen.findByText('The result is not known. Press again: sending it again is safe.'),
    ).toBeInTheDocument();
    await userEvent.click(confirmButton());

    expect(await screen.findByText('Issued')).toBeInTheDocument();
    expect(issue).toHaveBeenCalledTimes(2);
    expect(issue.mock.calls[0][0].commandId).toBe(issue.mock.calls[1][0].commandId);
    expect(issue.mock.calls[1][0].materialRequestId).toBe(request.materialRequestId);
    expect(issue.mock.calls[1][0].lines.map((line) => line.quantity)).toEqual([
      { value: '6', unit: 'MTR' },
      { value: '2', unit: 'PCE' },
    ]);
    expect(screen.getByRole('link', { name: 'Back to the allocation board' })).toHaveAttribute(
      'href',
      '/allocation',
    );
    expect(screen.getByRole('link', { name: 'See the stock' })).toHaveAttribute('href', '/stock');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('MRI-T17 TC4 says a quantity above the reservation and a closed request in plain words', async () => {
    const api = await allocatedApi();
    const issue = vi.spyOn(api, 'issue');
    issue.mockRejectedValueOnce(refusal('issue_exceeds_reservation'));
    issue.mockRejectedValueOnce(refusal('request_not_open'));
    renderIssue(api);

    await userEvent.click(within(await lineRow('ITEM-A')).getByRole('checkbox'));
    await userEvent.click(confirmButton());
    expect(
      await screen.findByText(
        'This is more than the reservation still holds. Open the request again and check the quantities.',
      ),
    ).toBeInTheDocument();

    await userEvent.click(confirmButton());
    expect(
      await screen.findByText(
        'This request is closed or cancelled, so nothing more can be issued.',
      ),
    ).toBeInTheDocument();
    expect(issue.mock.calls[0][0].commandId).not.toBe(issue.mock.calls[1][0].commandId);
  });

  it('#1562 TC1 names the expired lot and its date on the refused line', async () => {
    const api = await allocatedApi();
    vi.spyOn(api, 'issue').mockRejectedValue(
      new InventoryCommandFailure({
        code: 'stock_expired',
        message: 'Server words.',
        field: 'lines.0.stockKeyId',
        fieldMessage: 'This stock is past its expiry date. It cannot be used. (L-9, 2026-12-10)',
      }),
    );
    renderIssue(api);

    await userEvent.click(within(await lineRow('ITEM-A')).getByRole('checkbox'));
    await userEvent.click(confirmButton());

    expect(
      await within(await lineRow('ITEM-A')).findByText(
        'Lot L-9 expired on 10 Dec 2026. Expired stock cannot be used.',
      ),
    ).toBeInTheDocument();
  });

  it('#1562 TC2 shows the words of the server for a refusal it has no words for', async () => {
    const api = await allocatedApi();
    vi.spyOn(api, 'issue').mockRejectedValue(refusal('route_not_allowed'));
    renderIssue(api);

    await userEvent.click(within(await lineRow('ITEM-A')).getByRole('checkbox'));
    await userEvent.click(confirmButton());

    expect(await screen.findByText('Server words.')).toBeInTheDocument();
  });

  it('MRI-T17 TC5 shows the held lines but no pick, quantity box or confirm without the permission', async () => {
    renderIssue(await allocatedApi(), false);

    const itemA = await lineRow('ITEM-A');
    expect(within(itemA).getByText('10 m')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm issue' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Quantity to issue' })).toBeNull();
  });

  it('MRI-T17 TC1 says nothing is held when the request was never allocated', async () => {
    renderIssue(new MemoryMaterialRequestApi());

    expect(
      await screen.findByText(
        'No stock is held for this request. Allocate it from the board first.',
      ),
    ).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
  });

  it('INS-T03 TC5 shows the request history under the facts, with catalogue labels for the fields it knows', async () => {
    renderIssue(new MemoryMaterialRequestApi(), true, requestWithHistory.materialRequestId);

    const table = await screen.findByRole('table', { name: 'History' });
    const rows = within(table).getAllByRole('row');
    const cancelled = rows.find((row) => within(row).queryByText('cancelled') !== null);
    expect(within(cancelled ?? table).getByText('State')).toBeInTheDocument();
    expect(within(cancelled ?? table).getByText('open')).toBeInTheDocument();
    expect(within(table).getByText('Cancel reason')).toBeInTheDocument();
    expect(within(table).getByText('Lines')).toBeInTheDocument();
    expect(within(table).getAllByText('Planner').length).toBeGreaterThan(0);
  });

  it('INS-T03 TC5 shows the raw name of a field it does not know, and hides the values of an id field', async () => {
    const api = new MemoryMaterialRequestApi();
    const [stateRow] = materialRequestSample.history[requestWithHistory.materialRequestId] ?? [];
    if (stateRow === undefined) {
      throw new Error('The sample has no history for the second request.');
    }
    vi.spyOn(api, 'history').mockResolvedValue({
      rows: [
        { ...stateRow, fieldName: 'zone_note', before: null, after: 'north' },
        { ...stateRow, fieldName: 'zone_id', before: 'zone-old', after: 'zone-new' },
      ],
      nextPageToken: null,
    });
    renderIssue(api, true, requestWithHistory.materialRequestId);

    const table = await screen.findByRole('table', { name: 'History' });
    expect(within(table).getByText('zone_note')).toBeInTheDocument();
    expect(within(table).getByText('north')).toBeInTheDocument();
    expect(within(table).getByText('zone_id')).toBeInTheDocument();
    expect(within(table).getByText('Changed')).toBeInTheDocument();
    expect(within(table).queryByText('zone-new')).toBeNull();
  });
});
