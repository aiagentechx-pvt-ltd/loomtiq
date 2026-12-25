import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { itemImportErrors, itemImportLimits, itemMasterMessages } from '@loomtiq/contracts';
import {
  httpItemApi,
  ItemImport,
  MemoryItemApi,
  sampleDefinitions,
  sampleFileItems,
  type ItemApi,
} from '@loomtiq/master-data/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';

const itemFile = new File(['any'], 'items.csv');

function emptyStore() {
  return new MemoryItemApi([], sampleDefinitions, [], sampleFileItems);
}

function renderImport(api: ItemApi, { canSave = true, onOpenList = vi.fn() } = {}) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <ItemImport api={api} canSave={canSave} onOpenList={onOpenList} />
    </UiKitProvider>,
  );
}

function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Item file'), { target: { files: [file] } });
}

async function pick(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByTitle(option));
}

/** An answer that comes when the test says so. */
function heldAnswer<Answer>() {
  let resolve: (answer: Answer) => void = () => undefined;
  const promise = new Promise<Answer>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function importButton() {
  return screen.getByRole('button', { name: /Import$/ });
}

describe('item import', () => {
  it('#1473 TC1 downloads the template from the server, which knows the pack', () => {
    renderImport(httpItemApi());

    const link = screen.getByRole('link', { name: 'Download template' });

    expect(link).toHaveAttribute('href', '/v1/master-data/items/import/template');
    expect(link).toHaveAttribute('download');
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC2 lists every refusal by row and column, refused rows first', async () => {
    const api = emptyStore();
    const refusals = [
      { code: 'reference', field: 'base_unit', message: 'No such unit.', value: 'LB' },
      { code: 'invalid', field: 'attribute.attr_date', message: 'Not a date.', value: 'soon' },
      { code: 'invalid', field: null, message: 'Two rows in one.', value: null },
    ];
    vi.spyOn(api, 'previewImport').mockResolvedValue({
      ok: true,
      record: {
        rows: [
          { rowNumber: 2, code: 'A-1', name: 'One', outcome: 'ready', refusals: [] },
          { rowNumber: 3, code: null, name: 'Two', outcome: 'refused', refusals },
        ],
        readyCount: 1,
        refusedCount: 1,
      },
    });
    renderImport(api);

    choose(itemFile);

    expect(await screen.findByText('Row 3, column base_unit: No such unit.')).toBeInTheDocument();
    expect(screen.getByText('Row 3, column attribute.attr_date: Not a date.')).toBeInTheDocument();
    expect(screen.getByText('Row 3: Two rows in one.')).toBeInTheDocument();
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Two');
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC2 checks the file again when the user says how it writes numbers and dates', async () => {
    const api: ItemApi = emptyStore();
    const previewImport = vi.spyOn(api, 'previewImport');
    const commitImport = vi.spyOn(api, 'commitImport');
    renderImport(api);
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');

    await pick('Decimal separator', ',');
    await pick('Date format', 'DD/MM/YYYY');

    await waitFor(() => {
      expect(previewImport).toHaveBeenCalledTimes(3);
    });
    const [first, , last] = previewImport.mock.calls.map(([sent]) => sent);
    expect(first).toMatchObject({ decimalSeparator: '.', dateFormat: 'YYYY-MM-DD' });
    const chosen = { decimalSeparator: ',', dateFormat: 'DD/MM/YYYY' };
    expect(last).toMatchObject(chosen);
    await waitFor(() => {
      expect(importButton()).toBeEnabled();
    });
    fireEvent.click(importButton());
    await screen.findByText('Items created: 2');
    expect(commitImport).toHaveBeenCalledWith(expect.objectContaining(chosen));
  });

  it('#1473 TC2 checks a file with the formats chosen while it was still being read', async () => {
    const api: ItemApi = emptyStore();
    const previewImport = vi.spyOn(api, 'previewImport');
    const slow = new File(['any'], 'items.csv');
    const { promise: bytes, resolve: finishReading } = heldAnswer<ArrayBuffer>();
    vi.spyOn(slow, 'arrayBuffer').mockReturnValue(bytes);
    renderImport(api);
    choose(slow);

    await pick('Decimal separator', ',');
    finishReading(new ArrayBuffer(1));

    await screen.findByText('Rows ready to import: 2');
    expect(previewImport).toHaveBeenCalledOnce();
    expect(previewImport).toHaveBeenCalledWith(expect.objectContaining({ decimalSeparator: ',' }));
  });

  it('#1473 TC2 ignores a late answer for formats that were changed since', async () => {
    const api: ItemApi = emptyStore();
    type Answer = Awaited<ReturnType<ItemApi['previewImport']>>;
    const { promise: lateAnswer, resolve: answerLate } = heldAnswer<Answer>();
    vi.spyOn(api, 'previewImport').mockReturnValueOnce(lateAnswer);
    renderImport(api);
    choose(itemFile);
    await waitFor(() => {
      expect(api.previewImport).toHaveBeenCalledOnce();
    });
    await pick('Decimal separator', ',');
    await screen.findByText('Rows ready to import: 2');

    await act(async () => {
      answerLate({ ok: true, record: { rows: [], readyCount: 0, refusedCount: 0 } });
      await lateAnswer;
    });

    expect(screen.getByText('Rows ready to import: 2')).toBeInTheDocument();
  });

  it('#1473 TC3 imports a clean file, counts the items and leads to the list', async () => {
    const onOpenList = vi.fn();
    renderImport(emptyStore(), { onOpenList });
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');

    fireEvent.click(importButton());

    const created = await screen.findByText('Items created: 2');
    expect(document.activeElement).toContainElement(created);
    fireEvent.click(screen.getByRole('button', { name: 'Open the item list' }));
    expect(onOpenList).toHaveBeenCalledOnce();
  });

  it('#1473 TC4 says that the items of a file sent again exist', async () => {
    renderImport(emptyStore());
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');
    fireEvent.click(importButton());
    await screen.findByText('Items created: 2');

    choose(itemFile);

    expect(
      await screen.findByText(`Row 2, column code: ${itemMasterMessages.itemCodeTaken}`),
    ).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC4 shows the rows whose codes were taken after the preview', async () => {
    const api = emptyStore();
    renderImport(api);
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');
    for (const fileItem of sampleFileItems) {
      await api.create(fileItem);
    }

    fireEvent.click(importButton());

    expect(await screen.findByText(/^Row 2, column code: /)).toBeInTheDocument();
    expect(screen.getByText(itemImportErrors.rowsRefused.message)).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC5 shows the limit for a file that is too large, and sends nothing', async () => {
    const api = emptyStore();
    const previewImport = vi.spyOn(api, 'previewImport');
    renderImport(api);

    choose(new File([new Uint8Array(itemImportLimits.fileBytesMax + 1)], 'items.xlsx'));

    expect(await screen.findByRole('alert')).toHaveTextContent('The file is larger than 2 MB.');
    expect(previewImport).not.toHaveBeenCalled();
  });

  it('#1473 TC5 shows the reason the server gives for the whole file', async () => {
    const api = emptyStore();
    const message = 'The file has more than 2000 rows.';
    vi.spyOn(api, 'previewImport').mockResolvedValue({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'file', message }],
      },
    });
    renderImport(api);

    choose(itemFile);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC6 denies access without the save permission', () => {
    renderImport(emptyStore(), { canSave: false });

    expect(screen.queryByText('Item file')).not.toBeInTheDocument();
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#1473 sends the same command again when no answer came', async () => {
    const api = emptyStore();
    const saveItems = api.commitImport.bind(api);
    const commitImport = vi.spyOn(api, 'commitImport').mockImplementationOnce(async (command) => {
      await saveItems(command);
      throw new TypeError('Failed to fetch');
    });
    renderImport(api);
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');
    fireEvent.click(importButton());
    await screen.findByText('The result is not known. Press again: sending it again is safe.');
    expect(screen.getByLabelText('Item file')).toBeDisabled();

    await waitFor(() => {
      expect(importButton()).toBeEnabled();
    });
    fireEvent.click(importButton());

    expect(await screen.findByText('Items created: 2')).toBeInTheDocument();
    const [first, second] = commitImport.mock.calls;
    expect(second).toEqual(first);
  });

  it('#1473 checks the file again when the first check got no answer', async () => {
    const api = emptyStore();
    vi.spyOn(api, 'previewImport').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderImport(api);
    choose(itemFile);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Rows ready to import: 2')).toBeInTheDocument();
  });

  it('#1473 refuses a file of another format', async () => {
    renderImport(emptyStore());

    choose(new File(['any'], 'items.pdf'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a .csv or .xlsx file.');
  });

  it('#1473 imports the file as it was previewed, also when it changed on disk since', async () => {
    const api = emptyStore();
    const commitImport = vi.spyOn(api, 'commitImport');
    const changing = new File(['previewed'], 'items.csv');
    renderImport(api);
    choose(changing);
    await screen.findByText('Rows ready to import: 2');
    vi.spyOn(changing, 'arrayBuffer').mockRejectedValue(new Error('NotReadableError'));

    fireEvent.click(importButton());

    await screen.findByText('Items created: 2');
    const sent = commitImport.mock.calls[0]?.[0].file;
    expect(sent).not.toBe(changing);
    expect(await sent?.text()).toBe('previewed');
  });

  it('#1473 asks for the file again when the browser cannot read it', async () => {
    const locked = new File(['any'], 'items.csv');
    vi.spyOn(locked, 'arrayBuffer').mockRejectedValue(new Error('NotReadableError'));
    renderImport(emptyStore());

    choose(locked);

    expect(
      await screen.findByText('The file could not be read. Choose it again.'),
    ).toBeInTheDocument();
  });

  it('#1473 shows why the server turned the check away', async () => {
    const api = emptyStore();
    const message = 'Missing permission master-data.item.save.';
    vi.spyOn(api, 'previewImport').mockRejectedValue(new CommandNotJudgedError(403, message));
    renderImport(api);

    choose(itemFile);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});
