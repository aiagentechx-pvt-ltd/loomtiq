import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { integrationOperationErrors } from '@loomtiq/contracts';
import {
  integrationSampleIds,
  MemoryIntegrationApi,
  RunsScreen,
  type RunsScreenProps,
} from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const firstReceipt = '0199b2a0-7c31-7abc-8def-600000000001';
const secondReceipt = '0199b2a0-7c31-7abc-8def-600000000002';
const commandId = '0199b2a0-7c31-7abc-8def-000000000099';
const notOpen = integrationOperationErrors.deliveryNotOpen.message;

function renderRuns(props: Partial<RunsScreenProps> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  const shown = { api, canAct: true, ...props };
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <RunsScreen {...shown} />
    </UiKitProvider>,
  );
  return { ...view, api: shown.api };
}

const pickBox = (document: string) => screen.findByRole('checkbox', { name: `Pick ${document}` });
const pick = async (document: string) => userEvent.click(await pickBox(document));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.click(button(name));
const queueHeading = (count: number) =>
  screen.findByRole('heading', { name: `Error queue (${count} open)` });

const openDetails = async (document: string) =>
  userEvent.click(await screen.findByRole('button', { name: document }));

/** The dialog's own button has the name of the button that opened it. */
async function confirmDialog(name: string) {
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
}

async function filterBy(connection: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Connection' }));
  const option = (await screen.findAllByTitle(connection)).at(-1);
  if (!option) {
    throw new Error(`The filter has no connection ${connection}.`);
  }
  await userEvent.click(option);
}

describe('error queue', () => {
  it('#505 TC1 sends both picked documents again, and they leave the queue', async () => {
    const { api } = renderRuns();
    const retry = vi.spyOn(api, 'retryDeliveries');
    await queueHeading(14);

    await pick('GR-00001');
    await pick('GR-00002');
    await press('Retry selected (2)');

    await queueHeading(12);
    expect(retry.mock.calls[0]?.[0].deliveryIds).toEqual([firstReceipt, secondReceipt]);
    expect(screen.queryByText('GR-00001')).not.toBeInTheDocument();
    expect(button('Retry selected (0)')).toBeDisabled();
  });

  it('#505 TC1 a lost answer locks the queue and sends the same command again', async () => {
    const { api } = renderRuns();
    const retry = vi.spyOn(api, 'retryDeliveries').mockRejectedValueOnce(new Error('No answer'));
    await pick('GR-00001');

    await press('Retry selected (1)');
    await screen.findByRole('button', { name: 'Send it again' });
    expect(await pickBox('GR-00002')).toBeDisabled();
    await press('Send it again');

    await queueHeading(13);
    expect(retry.mock.calls[1]?.[0]).toEqual(retry.mock.calls[0]?.[0]);
  });

  it('#505 TC1 another connection clears what was picked', async () => {
    renderRuns();
    await pick('GR-00001');

    await filterBy('First system');
    expect(await screen.findByText('No document needs you')).toBeInTheDocument();
    await filterBy('Second system');

    expect(await pickBox('GR-00001')).not.toBeChecked();
  });

  it('#505 TC1 opens with the connection it was asked for', async () => {
    renderRuns({ connectionId: integrationSampleIds.healthyConnection });

    expect(await queueHeading(0)).toBeInTheDocument();
  });

  it('#505 TC1 loads the next page and keeps what was picked', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const all = await api.deliveries({});
    vi.spyOn(api, 'deliveries').mockImplementation(({ pageToken }) =>
      Promise.resolve({
        rows: pageToken === undefined ? all.rows.slice(0, 1) : all.rows.slice(1, 2),
        nextPageToken: pageToken === undefined ? 'next' : null,
        openCount: 2,
      }),
    );
    renderRuns({ api });
    await pick('GR-00001');

    await press('Load more');

    expect(await pickBox('GR-00002')).not.toBeChecked();
    expect(await pickBox('GR-00001')).toBeChecked();
  });

  it('#505 TC2 Ignore needs a reason', async () => {
    const { api } = renderRuns();
    const ignore = vi.spyOn(api, 'ignoreDelivery');
    await pick('GR-00001');
    await press('Ignore');

    await confirmDialog('Ignore');
    expect(screen.getByText('Enter a reason of 1 to 200 characters.')).toBeInTheDocument();
    expect(ignore).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Sent on paper');
    await confirmDialog('Ignore');

    await queueHeading(13);
    expect(ignore.mock.calls[0]?.[0]).toMatchObject({
      deliveryId: firstReceipt,
      reason: 'Sent on paper',
    });
  });

  it('#505 TC2 Mark posted manually needs a number, and a blank year is sent as none', async () => {
    const { api } = renderRuns();
    const markPosted = vi.spyOn(api, 'markPostedManually');
    await pick('GR-00001');
    await press('Mark posted manually');

    await confirmDialog('Mark posted manually');
    expect(screen.getByText('Enter a number of 1 to 100 characters.')).toBeInTheDocument();
    expect(markPosted).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: /^Document number/ }), 'X-77');
    await confirmDialog('Mark posted manually');

    await queueHeading(13);
    expect(markPosted.mock.calls[0]?.[0]).toMatchObject({
      deliveryId: firstReceipt,
      documentNumber: 'X-77',
      year: null,
    });
  });

  it('#505 TC2 only one picked document can be ignored or marked posted', async () => {
    renderRuns();
    await pick('GR-00001');
    await pick('GR-00002');

    expect(button('Ignore')).toBeDisabled();
    expect(button('Ignore')).toHaveAccessibleDescription(
      'Pick one document to ignore it or mark it posted.',
    );
    expect(button('Mark posted manually')).toBeDisabled();
  });

  it('#505 TC2 a lost answer in the dialog keeps the reason and sends it again', async () => {
    const { api } = renderRuns();
    const ignore = vi.spyOn(api, 'ignoreDelivery').mockRejectedValueOnce(new Error('No answer'));
    await pick('GR-00001');
    await press('Ignore');
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Sent on paper');

    await confirmDialog('Ignore');
    await screen.findByRole('button', { name: 'Send it again' });
    expect(screen.getByRole('textbox', { name: /^Reason/ })).toHaveValue('Sent on paper');
    await confirmDialog('Send it again');

    await queueHeading(13);
    expect(ignore.mock.calls[1]?.[0]).toEqual(ignore.mock.calls[0]?.[0]);
  });

  it('#505 TC2 a lost answer stays on the page after Cancel', async () => {
    const { api } = renderRuns();
    const ignore = vi.spyOn(api, 'ignoreDelivery').mockRejectedValueOnce(new Error('No answer'));
    await pick('GR-00001');
    await press('Ignore');
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Sent on paper');
    await confirmDialog('Ignore');
    await screen.findByRole('button', { name: 'Send it again' });

    await confirmDialog('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await press('Send it again');

    await queueHeading(13);
    expect(ignore.mock.calls[1]?.[0]).toEqual(ignore.mock.calls[0]?.[0]);
  });

  it('#505 TC4 a refusal that comes after the dialog was closed shows on the page', async () => {
    const { api } = renderRuns();
    let refuse = () => {};
    vi.spyOn(api, 'ignoreDelivery').mockImplementation(
      () =>
        new Promise((resolve) => {
          refuse = () =>
            resolve({
              ok: false,
              failure: {
                ...integrationOperationErrors.deliveryNotOpen,
                fields: [{ field: 'deliveryId', message: notOpen }],
              },
            });
        }),
    );
    await pick('GR-00001');
    await press('Ignore');
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Sent on paper');
    await confirmDialog('Ignore');
    await confirmDialog('Cancel');

    refuse();

    expect(await screen.findByText(`GR-00001: ${notOpen}`)).toBeInTheDocument();
  });

  it('#505 TC4 names the document that is no longer open, and sends none', async () => {
    const { api } = renderRuns();
    await pick('GR-00001');
    await pick('GR-00002');
    await api.retryDeliveries({ commandId, deliveryIds: [secondReceipt] });

    await press('Retry selected (2)');

    expect(await screen.findByText(`GR-00002: ${notOpen}`)).toBeInTheDocument();
    await queueHeading(13);
    expect(await pickBox('GR-00001')).toBeChecked();
  });

  it('#505 TC4 names the document in the dialog', async () => {
    const { api } = renderRuns();
    await pick('GR-00001');
    await press('Ignore');
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Sent on paper');
    await api.retryDeliveries({ commandId, deliveryIds: [firstReceipt] });

    await confirmDialog('Ignore');

    expect(
      await within(screen.getByRole('dialog')).findByText(`GR-00001: ${notOpen}`),
    ).toBeInTheDocument();
  });

  it('#505 TC3 shows how each try of a document ended and why', async () => {
    renderRuns();

    await openDetails('GR-00001');

    const [, ...tries] = within(
      await screen.findByRole('table', { name: 'Attempts' }),
    ).getAllByRole('row');
    expect(tries).toHaveLength(3);
    for (const attempt of tries) {
      expect(attempt).toHaveTextContent('FailedDocument refusedThe unit KGM is not mapped.');
    }
  });

  it('#505 TC3 View data sent shows the record', async () => {
    renderRuns();
    await openDetails('GR-00001');

    await userEvent.click(await screen.findByRole('button', { name: 'View data sent' }));

    const record = within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Record' });
    expect(record).toHaveTextContent('"kind": "goods_receipt"');
    expect(record).toHaveTextContent('"value": "12.5"');
  });

  it('#505 TC3 a document without a record says why, and has no data to view', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const detail = await api.delivery(firstReceipt);
    vi.spyOn(api, 'delivery').mockResolvedValue(
      Object.assign(detail, { record: null, attempts: [], message: 'Item item_a has no code.' }),
    );
    renderRuns({ api });

    await openDetails('GR-00001');

    const reason = 'The record could not be built, so nothing was sent. Item item_a has no code.';
    expect(await screen.findByText(reason)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'View data sent' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'GR-00001: details' })).not.toHaveTextContent(
      'Lines',
    );
  });

  it('#505 TC3 a document marked posted from its details shows its number and no more actions', async () => {
    renderRuns();
    await openDetails('GR-00001');
    const details = await screen.findByRole('region', { name: 'GR-00001: details' });

    await userEvent.click(
      await within(details).findByRole('button', { name: 'Mark posted manually' }),
    );
    await userEvent.type(screen.getByRole('textbox', { name: /^Document number/ }), 'X-77');
    await confirmDialog('Mark posted manually');

    expect(await within(details).findByText('Posted manually')).toBeInTheDocument();
    expect(within(details).getByText('X-77')).toBeInTheDocument();
    expect(
      within(details).queryByRole('button', { name: 'Mark posted manually' }),
    ).not.toBeInTheDocument();
  });

  it('#505 TC3 closes the details when the filter leaves their connection out', async () => {
    renderRuns();
    await openDetails('GR-00001');
    await screen.findByRole('region', { name: 'GR-00001: details' });

    await filterBy('First system');

    expect(screen.queryByRole('region', { name: 'GR-00001: details' })).not.toBeInTheDocument();
  });

  it.each([
    { documentNumber: 'X-77', words: 'Posted' },
    { documentNumber: null, words: 'Delivered' },
  ])('#505 TC3 a delivered document shows as $words', async ({ documentNumber, words }) => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const detail = await api.delivery(firstReceipt);
    vi.spyOn(api, 'delivery').mockResolvedValue({
      ...detail,
      status: 'delivered',
      externalReference: {
        system: 'file',
        documentNumber,
        year: null,
        lines: [],
        unitMappingsVersion: 2,
        sandbox: false,
      },
    });
    renderRuns({ api });
    await openDetails('GR-00001');

    const details = await screen.findByRole('region', { name: 'GR-00001: details' });

    expect(await within(details).findByText(words)).toBeInTheDocument();
  });

  it('#505 TC3 shows what each recent run did and how it ended', async () => {
    renderRuns();
    const runs = await screen.findByRole('table', { name: 'What each run did' });

    const [, ...rows] = within(runs).getAllByRole('row');

    expect(rows.map((row) => within(row).getAllByRole('cell').at(-1)?.textContent)).toEqual([
      'Running',
      'Partial',
      'Failed',
      'Done',
    ]);
    expect(rows[1]).toHaveTextContent('1m 12s');
  });

  it('#505 TC3 reads the runs of the period and connection chosen', async () => {
    const { api } = renderRuns();
    const runs = vi.spyOn(api, 'runs');
    await screen.findByRole('table', { name: 'What each run did' });

    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByTitle('Last 7 days'));
    await waitFor(() =>
      expect(
        within(screen.getByRole('table', { name: 'What each run did' })).getAllByRole('row'),
      ).toHaveLength(6),
    );
    await filterBy('First system');

    expect(await screen.findByText('No run in this period')).toBeInTheDocument();
    expect(runs.mock.lastCall?.[0].connectionId).toBe(integrationSampleIds.healthyConnection);
  });

  it('#505 TC3 counts the open errors of each connection again after an action', async () => {
    renderRuns();
    await pick('GR-00001');
    const openErrors = screen.getByRole('region', { name: 'Open errors by connection' });
    expect(openErrors).toHaveTextContent('Second system14');

    await press('Retry selected (1)');

    await waitFor(() => expect(openErrors).toHaveTextContent('Second system13'));
  });

  it('#505 TC5 each checkbox has a name of its own, also without a document number', async () => {
    renderRuns();
    await queueHeading(14);

    const names = screen
      .getAllByRole('checkbox')
      .map((checkbox) => checkbox.getAttribute('aria-label'));

    expect(new Set(names).size).toBe(14);
    expect(names).toContain('Pick Issue to production 1 Dec 2026 · 00000013');
  });

  it('#505 TC5 a user who may only look has nothing to pick or press', async () => {
    renderRuns({ canAct: false });
    await queueHeading(14);

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Retry selected/ })).not.toBeInTheDocument();
  });

  it('#505 TC5 a user who may only look has no action in its details', async () => {
    renderRuns({ canAct: false });
    await openDetails('GR-00001');
    await screen.findByRole('table', { name: 'Attempts' });

    expect(screen.queryByRole('button', { name: 'Mark posted manually' })).not.toBeInTheDocument();
  });

  it('#505 TC5 a slow health answer does not replace a newer one', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const before = await api.health();
    let answerLate = () => {};
    vi.spyOn(api, 'health').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerLate = () => resolve(before);
        }),
    );
    renderRuns({ api });
    await pick('GR-00001');
    await press('Retry selected (1)');
    const openErrors = screen.getByRole('region', { name: 'Open errors by connection' });
    await waitFor(() => expect(openErrors).toHaveTextContent('Second system13'));

    answerLate();
    await queueHeading(13);

    expect(openErrors).toHaveTextContent('Second system13');
  });

  it('#505 TC5 a failed health read does not hide the queue', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    vi.spyOn(api, 'health').mockRejectedValue(new Error('No answer'));
    renderRuns({ api, connectionId: integrationSampleIds.failingConnection });

    await queueHeading(14);
    expect(screen.getByText('This connection')).toBeInTheDocument();
  });

  it('#505 TC5 offers a retry when the queue could not be read', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    vi.spyOn(api, 'deliveries').mockRejectedValueOnce(new Error('No answer'));
    renderRuns({ api });

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByText('GR-00001')).toBeInTheDocument());
  });

  it('#505 TC5 axe finds no violation', async () => {
    const { container } = renderRuns();
    await openDetails('GR-00001');
    await screen.findByRole('table', { name: 'Attempts' });
    await screen.findByRole('table', { name: 'What each run did' });

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
