import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function importButton() {
  return screen.getByRole('button', { name: /Import$/ });
}

describe('item import', () => {
  it('#1473 TC1 downloads the template from the server, which knows the pack', () => {
    renderImport(httpItemApi());

    const link = screen.getByRole('link', { name: 'Download template' });

    expect(link).toHaveAttribute('href', '/master-data/items/import/template');
    expect(link).toHaveAttribute('download');
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC2 lists every refusal by row and column, refused rows first', async () => {
    const api = emptyStore();
    const refusals = [
      { column: 'base_unit', message: 'No such unit.' },
      { column: 'attribute.attr_date', message: 'Not a date.' },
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
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Two');
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC3 imports a clean file, counts the items and leads to the list', async () => {
    const onOpenList = vi.fn();
    renderImport(emptyStore(), { onOpenList });
    choose(itemFile);
    await screen.findByText('Rows ready to import: 2');

    fireEvent.click(importButton());

    expect(await screen.findByText('Items created: 2')).toBeInTheDocument();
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
    const [first] = sampleFileItems;
    if (first) {
      await api.create(first);
    }

    fireEvent.click(importButton());

    expect(await screen.findByText(/^Row 2, column code: /)).toBeInTheDocument();
    expect(screen.getByText(itemImportErrors.rowsRefused.message)).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('#1473 TC5 shows the limit for a file that is too large, and sends nothing', () => {
    const api = emptyStore();
    const previewImport = vi.spyOn(api, 'previewImport');
    renderImport(api);

    choose(new File([new Uint8Array(itemImportLimits.fileBytesMax + 1)], 'items.xlsx'));

    expect(screen.getByRole('alert')).toHaveTextContent('The file is larger than 2 MB.');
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

  it('#1473 refuses a file of another format', () => {
    renderImport(emptyStore());

    choose(new File(['any'], 'items.pdf'));

    expect(screen.getByRole('alert')).toHaveTextContent('Choose a .csv or .xlsx file.');
  });
});
