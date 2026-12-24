import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  integrationOperationErrors,
  integrationOperationLimits,
  type StockSnapshotPreview,
} from '@loomtiq/contracts';
import {
  integrationSampleIds,
  MemoryIntegrationApi,
  ReconcileScreen,
  type ReconcileScreenProps,
} from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { writeRefusal } from '@loomtiq/write/envelope';

afterEach(cleanup);

const { healthyConnection, failingConnection } = integrationSampleIds;
const stockFileText = 'Item code,Location code,Quantity,Unit';
const stockFile = new File([stockFileText], 'stock.csv');

function renderReconcile(props: Partial<ReconcileScreenProps> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  const shown = { api, canAct: true, ...props };
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReconcileScreen {...shown} />
    </UiKitProvider>,
  );
  return { ...view, api: shown.api };
}

const button = (name: string) => screen.findByRole('button', { name });
const press = async (name: string) => userEvent.click(await button(name));
const differences = () => screen.findByRole('table', { name: 'Stock that does not match' });
const importButton = async () =>
  within(await screen.findByRole('dialog')).findByRole('button', { name: /Import$/ });

/** An answer that arrives when the test says so. */
function heldAnswer<Answer>() {
  let resolve: (answer: Answer) => void = () => undefined;
  const promise = new Promise<Answer>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function chooseConnection(name: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Connection' }));
  const option = (await screen.findAllByTitle(name)).at(-1);
  if (!option) {
    throw new Error(`The list has no connection ${name}.`);
  }
  await userEvent.click(option);
}

async function openUpload() {
  await press('Upload stock file');
  return screen.findByRole('dialog');
}

function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText(/^Stock file/), { target: { files: [file] } });
}

async function typeDate(date: string) {
  const field = screen.getByLabelText(/Date the stock was read/);
  await userEvent.clear(field);
  await userEvent.type(field, `${date}{Enter}`);
}

async function typeTime(time: string) {
  const field = screen.getByLabelText(/Time the stock was read/);
  await userEvent.clear(field);
  await userEvent.type(field, time);
}

/** A file with the time it was read, ready to be previewed. */
async function fillUpload(file = stockFile) {
  await openUpload();
  await typeDate('2026-12-02');
  await typeTime('18:30');
  chooseFile(file);
}

type PreviewAnswer = Awaited<ReturnType<MemoryIntegrationApi['previewStockSnapshot']>>;

async function expectNoViolation(shown: HTMLElement) {
  const { violations } = await axe.run(shown, { resultTypes: ['violations'] });
  expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
}

const problemPreview: StockSnapshotPreview = {
  rowCount: 3,
  issueCount: 2,
  issues: [
    {
      rowNumber: 2,
      field: 'quantity',
      value: 'many',
      code: 'quantity_invalid',
      message: 'Enter a number.',
    },
    {
      rowNumber: 1,
      field: null,
      value: null,
      code: 'stock_snapshot_headers_wrong',
      message: 'A heading is missing.',
    },
  ],
};

describe('stock check result', () => {
  it('#506 TC3 shows the totals and which file was compared', async () => {
    renderReconcile();
    await differences();

    expect(screen.getByText('2,312')).toBeVisible();
    expect(screen.getByText('99.7%')).toBeVisible();
    expect(screen.getByText(/against the stock file of .* with 2,310 rows/)).toBeVisible();
  });

  it('#506 TC3 lists every difference with its sign and result, the largest first', async () => {
    renderReconcile();
    const rows = within(await differences())
      .getAllByRole('row')
      .slice(1);

    expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'item_e',
      'item_f',
      'item_c',
      'item_a',
      'item_b',
      'item_d',
    ]);
    expect(rows[2]).toHaveTextContent('+50');
    expect(rows[2]).toHaveTextContent('In flight');
    expect(rows[4]).toHaveTextContent('-6.5');
    expect(rows[5]).toHaveTextContent('Unit differs');
    expect(screen.getByText(/^In flight: the stock in Loomtiq changed/)).toBeVisible();
    expect(screen.getByText(/^Loomtiq never sends put-away/)).toBeVisible();
  });

  it('#506 TC3 draws 100 rows and shows the others when asked', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const check = await api.latestStockCheck(healthyConnection);
    const [row] = check?.rows ?? [];
    if (!check || !row) {
      throw new Error('The sample store has no stock check with a row.');
    }
    const rows = Array.from({ length: 130 }, (_, index) => ({ ...row, itemCode: `item_${index}` }));
    vi.spyOn(api, 'latestStockCheck').mockResolvedValue({ ...check, rows });
    renderReconcile({ api });

    expect(within(await differences()).getAllByRole('row')).toHaveLength(101);
    await press('Show more (30 left)');
    expect(within(await differences()).getAllByRole('row')).toHaveLength(131);
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });

  it('#506 TC3 says so when all stock matches', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const check = await api.latestStockCheck(healthyConnection);
    vi.spyOn(api, 'latestStockCheck').mockResolvedValue(check && { ...check, rows: [] });
    renderReconcile({ api });

    expect(await screen.findByText('All stock matches')).toBeVisible();
  });
});

describe('stock file upload', () => {
  it('#506 TC1 shows each problem with its row, column and value, and imports nothing', async () => {
    const { api } = renderReconcile();
    vi.spyOn(api, 'previewStockSnapshot').mockResolvedValue({ ok: true, result: problemPreview });
    await fillUpload();

    const issues = await screen.findByRole('table', { name: 'Problems in the file' });
    expect(
      within(issues).getByRole('row', { name: '2 Quantity many Enter a number.' }),
    ).toBeInTheDocument();
    expect(within(issues).getByRole('row', { name: /Whole file/ })).toBeInTheDocument();
    expect(await importButton()).toBeDisabled();
  });

  it('#506 TC2 imports a clean file and says that the check on screen is from before it', async () => {
    const { api } = renderReconcile();
    const importFile = vi.spyOn(api, 'importStockSnapshot');
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');

    await userEvent.click(await importButton());

    expect(await screen.findByText(/^The stock file is imported/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const sent = importFile.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      connectionId: healthyConnection,
      takenAt: '2026-12-02T18:30:00.000Z',
    });
    expect(sent?.file.name).toBe('stock.csv');
    expect(await sent?.file.text()).toBe(stockFileText);
  });

  it('#506 TC2 a changed time needs a new preview before the import', async () => {
    const { api } = renderReconcile();
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');
    const { promise, resolve } = heldAnswer<PreviewAnswer>();
    const preview = vi.spyOn(api, 'previewStockSnapshot').mockReturnValue(promise);

    await typeTime('19:00');
    expect(await importButton()).toBeDisabled();
    resolve({ ok: true, result: problemPreview });

    await screen.findByRole('table', { name: 'Problems in the file' });
    expect(preview.mock.calls.at(-1)?.[0].takenAt).toBe('2026-12-02T19:00:00.000Z');
    expect(await importButton()).toBeDisabled();
  });

  it('#506 TC1 a file with headings and no rows cannot be imported', async () => {
    const { api } = renderReconcile();
    vi.spyOn(api, 'previewStockSnapshot').mockResolvedValue({
      ok: true,
      result: { rowCount: 0, issueCount: 0, issues: [] },
    });
    await fillUpload();

    expect(await screen.findByText('The file has no rows.')).toBeInTheDocument();
    expect(await importButton()).toBeDisabled();
  });

  it('#506 TC1 a file over the limit is refused before it is sent', async () => {
    const { api } = renderReconcile();
    const preview = vi.spyOn(api, 'previewStockSnapshot');
    const large = new File(
      [new Uint8Array(integrationOperationLimits.snapshotFileBytesMax + 1)],
      'large.csv',
    );
    await fillUpload(large);

    expect(await screen.findByText('The file is larger than 5 MB.')).toBeInTheDocument();
    expect(preview).not.toHaveBeenCalled();
  });

  it('#506 TC1 a file that the browser cannot read is named as such', async () => {
    renderReconcile();
    const locked = new File(['x'], 'locked.csv');
    vi.spyOn(locked, 'arrayBuffer').mockRejectedValue(new Error('NotReadableError'));
    await fillUpload(locked);

    expect(
      await screen.findByText('The file could not be read. Choose it again.'),
    ).toBeInTheDocument();
  });

  it('#506 TC1 a refused preview shows its reason, and a lost one can be tried again', async () => {
    const { api } = renderReconcile();
    const preview = vi
      .spyOn(api, 'previewStockSnapshot')
      .mockRejectedValueOnce(new Error('No answer'))
      .mockResolvedValueOnce(
        writeRefusal({ code: 'file_unreadable', message: 'Save the file as UTF-8.' }, 'file'),
      );
    await fillUpload();
    await screen.findByText('The file could not be checked.');

    await press('Try again');

    expect(await screen.findByText(/Save the file as UTF-8/)).toBeInTheDocument();
    expect(preview).toHaveBeenCalledTimes(2);
    expect(await importButton()).toBeDisabled();
  });

  it('#506 TC2 a lost import answer locks the page and sends the same command again', async () => {
    const { api } = renderReconcile();
    const importFile = vi
      .spyOn(api, 'importStockSnapshot')
      .mockRejectedValueOnce(new Error('No answer'));
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');
    await userEvent.click(await importButton());

    await button('Send it again');
    expect(await importButton()).toBeDisabled();
    expect(screen.getByLabelText(/Time the stock was read/)).toBeDisabled();
    await press('Send it again');

    await screen.findByText(/^The stock file is imported/);
    expect(importFile.mock.calls[1]?.[0]).toBe(importFile.mock.calls[0]?.[0]);
  });
});

describe('stock file choices', () => {
  it('#506 TC2 the file chosen last counts, also when an earlier one is read later', async () => {
    const { api } = renderReconcile();
    const preview = vi.spyOn(api, 'previewStockSnapshot');
    const { promise, resolve } = heldAnswer<ArrayBuffer>();
    const slowFile = new File(['old'], 'slow.csv');
    vi.spyOn(slowFile, 'arrayBuffer').mockReturnValue(promise);
    await fillUpload(slowFile);

    chooseFile(stockFile);
    await screen.findByText('2,310 rows, no problems');
    await act(async () => {
      resolve(new ArrayBuffer(3));
      await promise;
    });

    expect(await screen.findByText('stock.csv')).toBeInTheDocument();
    expect(screen.queryByText('slow.csv')).not.toBeInTheDocument();
    expect(preview.mock.calls.map(([upload]) => upload.file.name)).toEqual(['stock.csv']);
  });

  it('#506 TC1 a time that is written wrongly is named once the field is left', async () => {
    renderReconcile();
    await openUpload();

    await typeTime('6:30');
    expect(screen.queryByText('Enter a 24-hour time such as 18:30.')).not.toBeInTheDocument();
    await userEvent.tab();

    expect(await screen.findByText('Enter a 24-hour time such as 18:30.')).toBeInTheDocument();
  });

  it('#506 TC2 another file takes the refusal of the last one away', async () => {
    const { api } = renderReconcile();
    const refusal = integrationOperationErrors.snapshotRowRepeated;
    vi.spyOn(api, 'importStockSnapshot').mockResolvedValue(writeRefusal(refusal));
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');
    await userEvent.click(await importButton());
    await screen.findByText(refusal.message);

    chooseFile(stockFile);

    await waitFor(() => expect(screen.queryByText(refusal.message)).not.toBeInTheDocument());
  });

  it('#506 TC2 a closed dialog leaves a lost import on the page, to be sent again', async () => {
    const { api } = renderReconcile();
    vi.spyOn(api, 'importStockSnapshot').mockRejectedValueOnce(new Error('No answer'));
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');
    await userEvent.click(await importButton());
    await button('Send it again');

    await press('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await button('Run check now')).toBeDisabled();
    await press('Send it again');

    expect(await screen.findByText(/^The stock file is imported/)).toBeVisible();
  });

  it('#506 TC2 after the first file, the page asks for the check and names no earlier one', async () => {
    renderReconcile({ connectionId: failingConnection });
    await fillUpload();
    await screen.findByText('2,310 rows, no problems');

    await userEvent.click(await importButton());

    expect(
      await screen.findByText('The stock file is imported. Run the check to compare it.'),
    ).toBeVisible();
  });
});

describe('stock check command', () => {
  it('#506 TC4 runs a check and shows its result', async () => {
    const { api } = renderReconcile();
    const run = vi.spyOn(api, 'runStockCheck');
    const earlierCheck = /^Checked 1 Dec 2026/;
    await screen.findByText(earlierCheck);

    await press('Run check now');

    await waitFor(() => expect(screen.queryByText(earlierCheck)).not.toBeInTheDocument());
    expect(await screen.findByText(/^Checked /)).toBeVisible();
    expect(run.mock.calls[0]?.[0].connectionId).toBe(healthyConnection);
  });

  it.each([integrationOperationErrors.noSnapshot, integrationOperationErrors.snapshotRowRepeated])(
    '#506 TC4 the refusal $code offers the upload',
    async (refusal) => {
      const { api } = renderReconcile();
      vi.spyOn(api, 'runStockCheck').mockResolvedValue(writeRefusal(refusal));
      await differences();
      await press('Run check now');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(refusal.message);
      await userEvent.click(within(alert).getByRole('button', { name: 'Upload stock file' }));

      expect(await screen.findByRole('dialog')).toBeInTheDocument();
      expect(screen.queryByText(refusal.message)).not.toBeInTheDocument();
    },
  );

  it('#506 TC4 another refusal offers no upload', async () => {
    const { api } = renderReconcile();
    vi.spyOn(api, 'runStockCheck').mockResolvedValue(
      writeRefusal({ code: 'forbidden', message: 'You may not run a check.' }),
    );
    await differences();
    await press('Run check now');

    const alert = await screen.findByRole('alert');
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });

  it('#506 TC4 a user who may only look has neither button', async () => {
    renderReconcile({ canAct: false });
    await differences();

    expect(screen.queryByRole('button', { name: 'Run check now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload stock file' })).not.toBeInTheDocument();
  });
});

describe('reconciliation page', () => {
  it('#506 TC3 another connection drops the last check', async () => {
    renderReconcile();
    await differences();

    await chooseConnection('Second system');

    expect(await screen.findByText(/^No check yet/)).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('#506 TC3 a check that arrives after another connection was chosen is dropped', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const check = await api.latestStockCheck(healthyConnection);
    const { promise, resolve } = heldAnswer<typeof check>();
    vi.spyOn(api, 'latestStockCheck').mockReturnValueOnce(promise);
    renderReconcile({ api, connectionId: healthyConnection });
    await screen.findByTitle('First system');

    await chooseConnection('Second system');
    await screen.findByText('No check yet');
    await act(async () => {
      resolve(check);
      await promise;
    });

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('No check yet')).toBeVisible();
  });

  it('#506 TC3 starts with the connection it is given', async () => {
    renderReconcile({ connectionId: failingConnection });

    expect(await screen.findByText(/^No check yet/)).toBeVisible();
    expect(screen.getByTitle('Second system')).toBeVisible();
  });

  it('#506 TC3 a failed read of the check can be tried again', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    vi.spyOn(api, 'latestStockCheck').mockRejectedValueOnce(new Error('No answer'));
    renderReconcile({ api });
    await screen.findByText('The last check could not be loaded.');

    await press('Try again');

    expect(await differences()).toBeVisible();
  });

  it('#506 TC3 says when there is no connection, and when they could not be read', async () => {
    const api = new MemoryIntegrationApi();
    vi.spyOn(api, 'health').mockRejectedValueOnce(new Error('No answer'));
    renderReconcile({ api });
    await screen.findByText('The connections could not be loaded.');

    await press('Try again');

    expect(await screen.findByText('No system is connected yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Run check now' })).not.toBeInTheDocument();
  });

  it('#506 TC5 has no accessibility faults, with the upload dialog open too', async () => {
    const { container } = renderReconcile();
    await differences();
    await expectNoViolation(container);

    await fillUpload();
    await screen.findByText('2,310 rows, no problems');
    await expectNoViolation(screen.getByRole('dialog'));
  });
});
