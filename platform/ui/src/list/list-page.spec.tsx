import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import {
  LIST_SEARCH_DEBOUNCE_MS,
  type ListRequest,
  type ListResponse,
} from '../patterns/list-query';
import { ListPage, type ListPageProps } from './list-page';

vi.mock('../grid/data-grid', () => ({
  DataGrid: ({
    paging,
    onSelectedChange,
    onFilterModelChange,
    context,
    rows,
  }: {
    onFilterModelChange?: (model: Record<string, unknown>) => void;
    rows?: Record<string, string>[];
    paging?: { page: number; total: number; onPageChange: (page: number) => void };
    onSelectedChange?: (rows: { id: string; code: string }[]) => void;
    context?: { showWhere?: boolean };
  }) => (
    <div>
      <button type="button" onClick={() => paging?.onPageChange(2)}>
        Page {paging?.page}
      </button>
      <button type="button" onClick={() => onSelectedChange?.([{ id: '1', code: 'N-001' }])}>
        Select note
      </button>
      <button type="button" onClick={() => onFilterModelChange?.({ code: { filter: 'N' } })}>
        Filter code
      </button>
      <span data-testid="total">{paging?.total}</span>
      <span>{context?.showWhere ? 'where-on' : 'where-off'}</span>
      {rows?.map((row) => (
        <p key={row.id} data-testid="row">
          {row.code} {row.name}
        </p>
      ))}
    </div>
  ),
}));

const note = { id: '1', code: 'N-001' };

function response(request: ListRequest): ListResponse<typeof note> {
  const matched = request.search.length > 0 ? [] : [note];
  return {
    rows: matched,
    total: matched.length,
    activeCount: matched.length,
    inactiveCount: 0,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// The first render of the list page is slow. Pay for it here, under the hook's timeout, so no test's
// own timeout carries it.
beforeAll(async () => {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <ListPage
        titleKey="list.entity.Notes"
        entityKey="list.entity.notes"
        recordKey="list.entity.note"
        actions={{ view: true, create: true, update: true, deactivate: true }}
        columns={[{ field: 'id' }]}
        codeOf={(row) => row.id}
        load={(request) => Promise.resolve(response(request))}
      />
    </UiKitProvider>,
  );
  await screen.findByTestId('total');
  cleanup();
});

describe('list search', () => {
  it('updates the field immediately and loads the debounced term from page 1', async () => {
    vi.useFakeTimers();
    const load = vi.fn((request: ListRequest) => Promise.resolve(response(request)));
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage
          titleKey="list.entity.Notes"
          entityKey="list.entity.notes"
          recordKey="list.entity.note"
          actions={{ view: true, create: true, update: true, deactivate: true }}
          columns={[{ field: 'code' }]}
          codeOf={(row) => row.code}
          load={load}
        />
      </UiKitProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ search: '', page: 1 }));

    fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ search: '', page: 2 }));

    const input = screen.getByRole('textbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'h' } });
    fireEvent.change(input, { target: { value: 'ha' } });
    expect(input).toHaveValue('ha');
    expect(load).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_SEARCH_DEBOUNCE_MS - 1);
    });
    expect(load).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(load).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ha', page: 1 }));
  });
});

const actions = { view: true, create: true, update: true, deactivate: true };

function renderPage(props: Partial<ListPageProps<{ id: string; code: string }>> = {}) {
  const load = vi.fn((request: ListRequest) => Promise.resolve(response(request)));
  const view = render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <ListPage
        titleKey="list.entity.Notes"
        entityKey="list.entity.notes"
        recordKey="list.entity.note"
        showHeader={false}
        actions={actions}
        columns={[{ field: 'code', filter: false }]}
        codeOf={(row) => row.code}
        load={load}
        {...props}
      />
    </UiKitProvider>,
  );
  return { load, ...view };
}

describe('list page options', () => {
  it('#776 TC5 names the status tablist after the list', async () => {
    renderPage();
    await screen.findByTestId('total');
    expect(screen.getByRole('tablist', { name: 'Notes' })).toContainElement(
      screen.getByRole('tab', { name: /^Active/ }),
    );
  });

  it('refetches when the request key changes and keeps the query otherwise', async () => {
    const load = vi.fn(() =>
      Promise.resolve({ rows: [note], total: 1, activeCount: 1, inactiveCount: 0 }),
    );
    const props = {
      titleKey: 'list.entity.Notes' as const,
      entityKey: 'list.entity.notes' as const,
      recordKey: 'list.entity.note' as const,
      showHeader: false,
      actions,
      columns: [{ field: 'code' as const }],
      codeOf: (row: { code: string }) => row.code,
      load,
      requestKey: 'company-a',
    };
    const view = render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage {...props} />
      </UiKitProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(1);

    view.rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage {...props} requestKey="company-a" />
      </UiKitProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(1);

    view.rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage {...props} requestKey="company-b" />
      </UiKitProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('returns to page 1 in one load when the request key changes', async () => {
    const { load, rerender } = renderPage({ requestKey: 'all' });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    const calls = load.mock.calls.length;

    rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage
          titleKey="list.entity.Notes"
          entityKey="list.entity.notes"
          recordKey="list.entity.note"
          showHeader={false}
          actions={actions}
          columns={[{ field: 'code', filter: false }]}
          codeOf={(row) => row.code}
          load={load}
          requestKey="pending"
        />
      </UiKitProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(calls + 1);
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
  });

  it('puts screen filters in the toolbar and counts them as filtered', async () => {
    const onClearFilters = vi.fn();
    renderPage({
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 }),
      filters: <span>Region filter</span>,
      filtersActive: true,
      onClearFilters,
      searchPlaceholderKey: 'list.search',
    });
    expect(await screen.findByText('No notes match these filters')).toBeInTheDocument();
    const toolbar = document.querySelector('.lq-list-toolbar');
    expect(toolbar).toContainElement(screen.getByText('Region filter'));
    const search = screen.getByRole('textbox', { name: 'Search' });
    expect(search).toHaveAttribute('placeholder', 'Search');
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it('hides New on an empty Active tab when inactive rows still exist', async () => {
    renderPage({
      strictEmptyFirst: true,
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 2 }),
    });
    expect(await screen.findByText('No notes yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New note' })).not.toBeInTheDocument();
  });

  it('shows no tab counts while loading or after a failed read, never 0', async () => {
    let fail: (reason: Error) => void = () => {};
    renderPage({
      load: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    });
    expect(screen.getByRole('tab', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Inactive' })).toBeInTheDocument();
    await act(async () => fail(new Error('down')));
    expect(screen.getByRole('tab', { name: 'Active' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Active 0' })).not.toBeInTheDocument();
  });

  it('offers New when both tab counts are zero', async () => {
    renderPage({
      strictEmptyFirst: true,
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 }),
    });
    expect(await screen.findByRole('button', { name: 'New note' })).toBeInTheDocument();
  });

  it('with no rows at all, draws Nothing yet and hides the filters', async () => {
    renderPage({
      strictEmptyFirst: true,
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 }),
    });
    await screen.findByText('No notes yet');
    expect(document.querySelector('.lq-empty')).toHaveAttribute('data-kind', 'nothing-yet');
    expect(document.querySelector('.lq-list-toolbar')).toBeNull();
  });

  it('offers New once, in the header, when the page has one', async () => {
    renderPage({
      showHeader: true,
      strictEmptyFirst: true,
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 }),
    });
    await screen.findByText('No notes yet');
    expect(screen.getAllByRole('button', { name: 'New note' })).toHaveLength(1);
  });

  it('keeps the filters on No match', async () => {
    renderPage({
      load: () => Promise.resolve({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 }),
      filtersActive: true,
      onClearFilters: vi.fn(),
    });
    await screen.findByText('No notes match these filters');
    expect(document.querySelector('.lq-empty')).toHaveAttribute('data-kind', 'no-match');
    expect(document.querySelector('.lq-list-toolbar')).not.toBeNull();
  });

  it('skips the confirm when a status change is blocked', async () => {
    const onDeactivate = vi.fn();
    renderPage({
      onDeactivate,
      prepareStatusChange: () =>
        Promise.resolve({
          rows: [],
          blockedMessage: 'North has active branches or warehouses.',
          whereUsed: [{ key: 'branch', label: 'Branch F1 · Main Branch' }],
        }),
    });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('North has active branches or warehouses.')).toBeInTheDocument();
    expect(await screen.findByText('Branch F1 · Main Branch')).toBeInTheDocument();
    expect(onDeactivate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /^Deactivate/ })).not.toBeInTheDocument();
  });

  it('keeps Where used and the empty slot unless the screen turns them off', async () => {
    const onDeactivate = vi.fn();
    renderPage({ onDeactivate });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('where-on')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Nothing else uses this record.')).toBeInTheDocument();
    expect(onDeactivate).not.toHaveBeenCalled();
  });

  it('omits Where used and the empty where-used slot when the caller turns them off', async () => {
    const onDeactivate = vi.fn();
    renderPage({ onDeactivate, showWhereUsed: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('where-off')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    expect(screen.queryByText('Nothing else uses this record.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export selected' })).not.toBeInTheDocument();
  });

  it('deactivates once for a double click, holding the button while it runs', async () => {
    let settle: () => void = () => {};
    const onDeactivate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    renderPage({ onDeactivate, showWhereUsed: false });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Deactivate' });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(confirm).toHaveAttribute('aria-busy', 'true');
    });
    fireEvent.click(confirm);
    await act(async () => {
      settle();
      await Promise.resolve();
    });
    expect(onDeactivate).toHaveBeenCalledOnce();
  });

  it('names the record and asks with the destructive verb, Cancel first', async () => {
    const onDeactivate = vi.fn(() => Promise.resolve());
    renderPage({ onDeactivate, showWhereUsed: false, nameOf: () => 'North note' });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Deactivate note North note (N-001)')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'It moves to the Inactive tab. History is kept. It can be reactivated.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    const deactivate = within(dialog).getByRole('button', { name: 'Deactivate' });
    expect(deactivate).toHaveClass('ant-btn-dangerous');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    });
    fireEvent.click(deactivate);
    await waitFor(() => {
      expect(onDeactivate).toHaveBeenCalledWith([note]);
    });
  });

  it('names the record by code when the screen gives no name', async () => {
    renderPage({ showWhereUsed: false });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Deactivate note N-001')).toBeInTheDocument();
  });

  it('shows In use once, as the Where used column heading', async () => {
    renderPage({
      prepareStatusChange: () =>
        Promise.resolve({
          rows: [],
          blockedMessage: 'North has active branches or warehouses.',
          whereUsed: [{ key: 'branch', label: 'Branch F1 · Main Branch' }],
        }),
    });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText('In use')).toHaveLength(1);
  });
});

type Item = { id: string; code: string; name: string };

const savedItem: Item = { id: '1', code: 'N-001', name: 'Old name' };
const itemRows: Item[] = [savedItem, { id: '2', code: 'N-002', name: 'Second' }];
const itemsResponse: ListResponse<Item> = {
  rows: itemRows,
  total: 12,
  activeCount: 5,
  inactiveCount: 1,
};

describe('PERF-F11 replace a saved row', () => {
  function renderItems(
    replaceRow?: { row: Item; token: number },
    props: Partial<ListPageProps<Item>> = {},
    answer: (call: number) => Promise<ListResponse<Item>> = () => Promise.resolve(itemsResponse),
  ) {
    const load = vi.fn((_request: ListRequest) => answer(load.mock.calls.length));
    const page = (next?: { row: Item; token: number }) => (
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage<Item>
          titleKey="list.entity.Notes"
          entityKey="list.entity.notes"
          recordKey="list.entity.note"
          showHeader={false}
          actions={actions}
          columns={[
            { field: 'code', filter: false },
            { field: 'name', filter: false },
          ]}
          codeOf={(row) => row.code}
          nameOf={(row) => row.name}
          load={load}
          replaceRow={next}
          {...props}
        />
      </UiKitProvider>
    );
    const view = render(page(replaceRow));
    return { load, replace: (next: { row: Item; token: number }) => view.rerender(page(next)) };
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve();
    });
  }

  const renamed: Item = { id: '1', code: 'N-001', name: 'New name' };

  // The grid mock has no sort control, so the sorted column is the default one (code), unchanged here.
  it('PERF-F11 TC1 a saved row with an unchanged sorted value is swapped without a load', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 });
    await settle();
    replace({ row: renamed, token: 1 });
    await settle();
    expect(screen.getByText('N-001 New name')).toBeInTheDocument();
    expect(screen.queryByText('N-001 Old name')).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('PERF-F11 TC2 a changed sorted value loads again', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 });
    await settle();
    replace({ row: { ...renamed, code: 'N-009' }, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['search text', 'search'],
    ['a screen filter', 'screen'],
    ['a column filter', 'column'],
  ])('PERF-F11 TC3 %s loads again', async (_name, kind) => {
    const { load, replace } = renderItems(
      { row: savedItem, token: 0 },
      kind === 'screen' ? { filtersActive: true } : {},
    );
    await settle();
    if (kind === 'search') {
      vi.useFakeTimers();
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'N' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIST_SEARCH_DEBOUNCE_MS);
      });
      vi.useRealTimers();
    }
    if (kind === 'column') {
      fireEvent.click(screen.getByRole('button', { name: 'Filter code' }));
      await settle();
    }
    const before = load.mock.calls.length;
    replace({ row: renamed, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(before + 1);
  });

  it('PERF-F11 TC4 a row not on the page loads again', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 });
    await settle();
    replace({ row: { id: '9', code: 'N-009', name: 'Elsewhere' }, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('PERF-F11 TC5 a sorted column with no field loads again', async () => {
    const { load, replace } = renderItems(
      { row: savedItem, token: 0 },
      { columns: [{ colId: 'code', valueGetter: (params) => params.data?.code }] },
    );
    await settle();
    replace({ row: renamed, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('PERF-F11 TC6 totals, tab counts and the selection stay', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Select note' }));
    replace({ row: renamed, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tab', { name: 'Active 5' })).toBeInTheDocument();
    expect(screen.getByTestId('total')).toHaveTextContent('12');
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Deactivate note New name (N-001)')).toBeInTheDocument();
  });

  it('PERF-F11 TC4 a replace while a load is pending loads again and shows the second answer', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 }, {}, (call) =>
      call === 1
        ? new Promise<ListResponse<Item>>(() => {})
        : Promise.resolve({
            ...itemsResponse,
            rows: [{ ...savedItem, name: 'Second answer' }],
          }),
    );
    replace({ row: renamed, token: 1 });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByText('N-001 Second answer')).toBeInTheDocument();
  });

  it('PERF-F11 TC7 a re-render with the same token changes nothing', async () => {
    const { load, replace } = renderItems({ row: savedItem, token: 0 });
    await settle();
    replace({ row: renamed, token: 0 });
    await settle();
    expect(screen.getByText('N-001 Old name')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('KIT-08 first query takes its sort from the column definitions', () => {
  const sortedByName: ListPageProps<Item>['columns'] = [
    { field: 'code', filter: false },
    { field: 'name', filter: false, sort: 'asc' },
  ];

  function renderSorted(columns: ListPageProps<Item>['columns']) {
    const load = vi.fn((_request: ListRequest) => Promise.resolve(itemsResponse));
    const page = (replaceRow?: { row: Item; token: number }) => (
      <UiKitProvider timeZone="Asia/Kolkata">
        <ListPage<Item>
          titleKey="list.entity.Notes"
          entityKey="list.entity.notes"
          recordKey="list.entity.note"
          showHeader={false}
          actions={actions}
          columns={columns}
          codeOf={(row) => row.code}
          load={load}
          replaceRow={replaceRow}
        />
      </UiKitProvider>
    );
    const view = render(page({ row: savedItem, token: 0 }));
    return { load, replace: (next: { row: Item; token: number }) => view.rerender(page(next)) };
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve();
    });
  }

  it('KIT-08 TC1 a column sorted ascending on name is what the first load asks for', async () => {
    const { load } = renderSorted(sortedByName);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ sortField: 'name', sortDirection: 'asc' }),
    );
  });

  it('KIT-08 TC1 a descending column and a column id give the direction and the id', async () => {
    const { load } = renderSorted([{ colId: 'fullName', field: 'name', sort: 'desc' }]);
    await settle();
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ sortField: 'fullName', sortDirection: 'desc' }),
    );
  });

  it('KIT-08 TC2 with no column sorted the first load asks for code ascending', async () => {
    const { load } = renderSorted([{ field: 'code' }, { field: 'name' }]);
    await settle();
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ sortField: 'code', sortDirection: 'asc' }),
    );
  });

  it('KIT-08 TC3 a saved row on a list sorted by name is swapped without a load', async () => {
    const { load, replace } = renderSorted(sortedByName);
    await settle();
    replace({ row: { ...savedItem, code: 'N-009' }, token: 1 });
    await settle();
    expect(screen.getByText('N-009 Old name')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
