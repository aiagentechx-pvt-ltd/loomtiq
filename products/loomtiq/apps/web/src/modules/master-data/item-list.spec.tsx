import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  ItemList,
  ItemListActions,
  MemoryItemApi,
  sampleDefinitions,
  sampleItem,
  sampleItems,
  sampleUnits,
  type ItemApi,
} from '@loomtiq/master-data/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { settleFile, settleGrid, stubGridViewport } from '../../test/grid-layout';

beforeAll(() => {
  stubGridViewport();
});

afterEach(async () => {
  await settleGrid();
});

afterAll(async () => {
  await settleFile();
});

function sampleApi() {
  return new MemoryItemApi(sampleItems, sampleDefinitions);
}

function renderList(api: ItemApi, can: { canSave: boolean; canEdit: boolean }) {
  const onCreate = vi.fn();
  const onOpen = vi.fn();
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <ItemListActions canSave={can.canSave} onCreate={onCreate} onImport={() => undefined} />
      <ItemList api={api} units={sampleUnits} {...can} onCreate={onCreate} onOpen={onOpen} />
    </UiKitProvider>,
  );
  return { onCreate, onOpen };
}

const editor = { canSave: true, canEdit: true };

async function rowOf(code: string): Promise<HTMLElement> {
  const row = (await screen.findByText(code)).closest<HTMLElement>('[role="row"]');
  if (!row) {
    throw new Error(`The list has no row for ${code}.`);
  }
  return row;
}

describe('item list', () => {
  it('#1470 TC1 TC6 shows code, name, class label, unit and status, the active items first', async () => {
    renderList(sampleApi(), editor);

    const row = within(await rowOf('ITEM-002'));
    for (const text of ['Item 2', 'Class B', 'KG', 'Active']) {
      expect(row.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByRole('tab', { name: 'Active 3' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Inactive 1' })).toBeInTheDocument();
    expect(screen.queryByText('class_b')).not.toBeInTheDocument();
  });

  it('#1470 TC2 marks an incomplete item, and the filter leaves only those', async () => {
    renderList(sampleApi(), editor);
    expect(within(await rowOf('ITEM-001')).getByText('Incomplete')).toBeInTheDocument();
    expect(within(await rowOf('ITEM-002')).queryByText('Incomplete')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Incomplete only' }));

    await waitFor(() => {
      expect(screen.queryByText('ITEM-002')).not.toBeInTheDocument();
    });
    expect(await rowOf('ITEM-001')).toBeInTheDocument();
    expect(screen.getByText('1–1 of 1 items')).toBeInTheDocument();
  });

  it('#1470 TC3 sends the search and shows what it finds', async () => {
    const api = sampleApi();
    const list = vi.spyOn(api, 'list');
    renderList(api, editor);
    await rowOf('ITEM-001');

    fireEvent.change(screen.getByPlaceholderText('Search code or name'), {
      target: { value: 'item 3' },
    });

    await waitFor(() => {
      expect(screen.queryByText('ITEM-001')).not.toBeInTheDocument();
    });
    expect(await rowOf('ITEM-003')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'item 3' }));
  });

  it('#1470 TC3 asks for the second page with the last code of the first', async () => {
    const thirtyItems = Array.from({ length: 30 }, (_, index) => sampleItem(index + 1));
    const api = new MemoryItemApi(thirtyItems, sampleDefinitions);
    const list = vi.spyOn(api, 'list');
    renderList(api, editor);
    await rowOf('ITEM-001');

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    expect(await screen.findByText('26–30 of 30 items')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ afterCode: 'ITEM-025' }));
  });

  it('#1470 TC3 shows the third page after two fast clicks on Next', async () => {
    const sixtyItems = Array.from({ length: 60 }, (_, index) => sampleItem(index + 1));
    renderList(new MemoryItemApi(sixtyItems, sampleDefinitions), editor);
    await rowOf('ITEM-001');

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    expect(await rowOf('ITEM-051')).toBeInTheDocument();
    expect(screen.getByText('51–60 of 60 items')).toBeInTheDocument();
  });

  it('#1470 TC4 offers New item and Import only to who may save', async () => {
    renderList(sampleApi(), { canSave: false, canEdit: false });
    await rowOf('ITEM-001');

    expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import items' })).not.toBeInTheDocument();
  });

  it('#1470 TC4 New item asks the page for a new item', async () => {
    const { onCreate } = renderList(sampleApi(), editor);
    await rowOf('ITEM-001');

    fireEvent.click(screen.getByRole('button', { name: 'New item' }));

    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('#1470 TC4 Edit opens the item of that row', async () => {
    const { onOpen } = renderList(sampleApi(), editor);

    fireEvent.click(within(await rowOf('ITEM-001')).getByRole('button', { name: 'Edit' }));

    expect(onOpen).toHaveBeenCalledWith(sampleItem(1).id);
  });

  it('#1470 TC5 shows a failed read with Try again, which reads again', async () => {
    const api = sampleApi();
    vi.spyOn(api, 'definitions').mockRejectedValueOnce(new Error('No answer.'));
    renderList(api, editor);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await rowOf('ITEM-001')).toBeInTheDocument();
  });

  it('#1470 TC5 shows the empty state when there are no items', async () => {
    renderList(new MemoryItemApi([], sampleDefinitions), editor);

    expect(await screen.findByText('No items yet')).toBeInTheDocument();
  });

  it('#1470 TC6 shows no class column and no class filters when the pack has no classes', async () => {
    renderList(new MemoryItemApi([sampleItem(1)], { classes: [], attributes: [] }), editor);
    await rowOf('ITEM-001');

    expect(screen.queryByRole('columnheader', { name: 'Class' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Incomplete only' })).not.toBeInTheDocument();
  });
});
