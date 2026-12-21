import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CostCentreData, UnitDetailData, UnitNode } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  CostCentreScreen,
  HierarchyScreen,
  type CostCentreApi,
  type UnitApi,
} from '@loomtiq/org/ui';

const id = (n: number) => `0199b2a0-7c31-7abc-8def-${String(n).padStart(12, '0')}`;

function node(
  n: number,
  level: UnitNode['level'],
  code: string,
  name: string,
  parent: number | null,
): UnitNode {
  return {
    id: id(n),
    level,
    code,
    name,
    active: true,
    activeFrom: '2024-04-01',
    inactiveFrom: null,
    parentId: parent === null ? null : id(parent),
    version: 1,
  };
}

const rows: UnitNode[] = [
  node(1, 'company', 'AVI', 'Demo Industries', null),
  node(2, 'division', 'PL', 'Food', 1),
  node(3, 'branch', '1003', 'Eastfield assembly plant', 2),
];

const detail: UnitDetailData = {
  ...(rows[2] as UnitNode),
  path: [rows[0], rows[1], rows[2]] as UnitDetailData['path'],
  parent: { id: id(2), level: 'division', code: 'PL', name: 'Food' },
  address: 'Gat 214, Patas road, Eastfield',
  changes: [
    {
      effectiveOn: '2025-06-01',
      kind: 'moved',
      parent: { level: 'zone', code: 'RIV', name: 'Riverside' },
      previous: { level: 'zone', code: 'NTG', name: 'Northgate' },
      reason: 'Closer to the plant',
      by: 'Asha Kulkarni',
      recordedAt: '2025-05-20T00:00:00.000Z',
    },
    {
      effectiveOn: '2024-04-01',
      kind: 'created',
      parent: { level: 'division', code: 'PL', name: 'Food' },
      previous: null,
      reason: null,
      by: 'Sanjay Rao',
      recordedAt: '2024-04-01T00:00:00.000Z',
    },
  ],
  createdAt: '2024-04-01T00:00:00.000Z',
  updatedAt: '2024-04-01T00:00:00.000Z',
};

function unitApi(overrides: Partial<UnitApi> = {}): UnitApi {
  return {
    tree: () => Promise.resolve({ asOf: '2026-11-21', rows }),
    detail: () => Promise.resolve(detail),
    parentOptions: () =>
      Promise.resolve({
        level: 'branch',
        parentLevel: 'zone',
        rows: [],
        nextPageToken: null,
      }),
    costCentres: () => Promise.resolve([]),
    create: () => Promise.resolve({ ok: true, data: rows[2] as UnitNode }),
    createBranch: () =>
      Promise.resolve({ ok: true, data: { id: id(3), name: 'Eastfield assembly plant' } }),
    move: () => Promise.resolve({ ok: true, data: rows[2] as UnitNode }),
    setInactive: () => Promise.resolve({ ok: true, data: rows[2] as UnitNode }),
    ...overrides,
  };
}

function renderHierarchy(
  api: UnitApi,
  flags: { canSave: boolean; canEdit: boolean; canCreateBranch?: boolean } = {
    canSave: true,
    canEdit: true,
  },
) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <HierarchyScreen api={api} today="2026-11-21" {...flags} />
    </UiKitProvider>,
  );
}

const company = { id: id(1), level: 'company' as const, code: 'AVI', name: 'Demo Industries' };

function parentRow(n: number, code: string, name: string) {
  return { id: id(n), level: 'zone' as const, code, name, path: [company] };
}

function parentPage(parents: ReturnType<typeof parentRow>[], nextPageToken: string | null = null) {
  return Promise.resolve({
    level: 'branch' as const,
    parentLevel: 'zone' as const,
    rows: parents,
    nextPageToken,
  });
}

function optionLabels() {
  return screen.getAllByRole('option', { hidden: true }).map((o) => o.getAttribute('aria-label'));
}

function openParentPicker() {
  const picker = screen.getByRole('combobox', { name: 'Parent unit' });
  fireEvent.mouseDown(picker);
  return picker;
}

describe('hierarchy screen', () => {
  it('shows the tree, searches it, and shows the detail of a unit', async () => {
    renderHierarchy(unitApi());
    expect(await screen.findByText('Eastfield assembly plant')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a unit'), { target: { value: 'nothing here' } });
    expect(await screen.findByText('No unit matches.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a unit'), { target: { value: '1003' } });
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    expect(await screen.findByRole('heading', { name: 'Eastfield assembly plant' })).toBeTruthy();
    expect(screen.getByText('Gat 214, Patas road, Eastfield')).toBeTruthy();
    expect(screen.getByText('Created under Division PL Food')).toBeTruthy();
    expect(screen.getByText('Moved from Zone NTG Northgate to Zone RIV Riverside')).toBeTruthy();
    expect(screen.getByText('Reason: Closer to the plant')).toBeTruthy();
    expect(screen.getByText('Sanjay Rao')).toBeTruthy();
    expect(screen.getByText('No cost centres are mapped to this unit.')).toBeTruthy();
    expect(screen.getByText('Warehouses are set up in a later release.')).toBeTruthy();
    expect(screen.getAllByText('1 Apr 2024')).toHaveLength(2);
  });

  it('hides write actions without the grants', async () => {
    renderHierarchy(unitApi(), { canSave: false, canEdit: false });
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    await screen.findByRole('heading', { name: 'Eastfield assembly plant' });
    expect(screen.queryByText('New unit')).toBeNull();
    expect(screen.queryByText('Make inactive')).toBeNull();
    expect(screen.queryByText('Move')).toBeNull();
  });

  it('marks a unit that starts later with its start date', async () => {
    const later: UnitNode = {
      ...node(4, 'division', 'NEXT', 'Starts next year', 1),
      active: false,
      activeFrom: '2027-04-01',
    };
    renderHierarchy(
      unitApi({ tree: () => Promise.resolve({ asOf: '2026-11-21', rows: [...rows, later] }) }),
    );
    expect(await screen.findByText('Starts next year')).toBeTruthy();
    expect(screen.getByText('From 1 Apr 2027')).toBeTruthy();
  });

  it('still shows the unit when its cost centres cannot be read', async () => {
    renderHierarchy(unitApi({ costCentres: () => Promise.reject(new Error('403')) }));
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    expect(await screen.findByRole('heading', { name: 'Eastfield assembly plant' })).toBeTruthy();
    expect(await screen.findByText('Cost centres could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('No cost centres are mapped to this unit.')).toBeNull();
  });

  it('moves a unit under a parent in the same company, from a date, with a reason', async () => {
    const move = vi.fn(() => Promise.resolve({ ok: true as const, data: rows[2] as UnitNode }));
    const parentOptions = vi.fn(() =>
      Promise.resolve({
        level: 'branch' as const,
        parentLevel: 'zone' as const,
        rows: [parentRow(9, 'RIV', 'Riverside')],
        nextPageToken: null,
      }),
    );
    renderHierarchy(unitApi({ move, parentOptions }));
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    fireEvent.click(await screen.findByText('Move'));
    expect(await screen.findByText('Move Eastfield assembly plant')).toBeTruthy();
    expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', { companyId: id(1) });
    fireEvent.mouseDown(await screen.findByLabelText('New parent'));
    fireEvent.click(await screen.findByText('RIV · Riverside'));
    fireEvent.change(screen.getByLabelText(/^Reason/), {
      target: { value: 'Closer to the plant' },
    });
    fireEvent.click(screen.getByText('Move from 21 Nov 2026'));
    await waitFor(() => {
      expect(move).toHaveBeenCalledWith(id(3), {
        parentId: id(9),
        effectiveFrom: '2026-11-21',
        reason: 'Closer to the plant',
        version: 1,
      });
    });
    expect(
      await screen.findByText(
        'Eastfield assembly plant moves to Zone RIV Riverside from 21 Nov 2026.',
      ),
    ).toBeTruthy();
  });

  it('asks for the inactive date and sends it with the version', async () => {
    const setInactive = vi.fn(() =>
      Promise.resolve({ ok: true as const, data: rows[2] as UnitNode }),
    );
    renderHierarchy(unitApi({ setInactive }));
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    fireEvent.click(await screen.findByText('Make inactive'));
    expect(await screen.findByText('Make Eastfield assembly plant inactive')).toBeTruthy();
    expect(screen.getByText(/stops new work from the date you choose/)).toBeTruthy();
    fireEvent.click(screen.getByText('Make inactive from 21 Nov 2026'));
    await waitFor(() => {
      expect(setInactive).toHaveBeenCalledWith(id(3), { inactiveFrom: '2026-11-21', version: 1 });
    });
  });

  it('shows the duplicate-code message under the code and the parent path hint', async () => {
    const message =
      '1002 is already Lakeside plant. Codes never repeat, inactive units included. Next free code: 1006.';
    const createBranch = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        failure: {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'code', message }],
        },
      }),
    );
    const api = unitApi({
      parentOptions: () =>
        Promise.resolve({
          level: 'branch',
          parentLevel: 'zone',
          rows: [
            {
              id: id(9),
              level: 'zone',
              code: 'RIV',
              name: 'Riverside',
              path: [
                { id: id(1), level: 'company', code: 'AVI', name: 'Demo Industries' },
                { id: id(2), level: 'division', code: 'PL', name: 'Food' },
                { id: id(8), level: 'region', code: 'MAH', name: 'Midlands' },
              ],
            },
          ],
          nextPageToken: null,
        }),
      createBranch,
    });
    renderHierarchy(api, { canSave: true, canEdit: true, canCreateBranch: true });
    fireEvent.click(await screen.findByText('New unit'));
    fireEvent.mouseDown(await screen.findByLabelText('Parent unit'));
    fireEvent.click(await screen.findByText('RIV · Riverside'));
    expect(await screen.findByText(/Food › Midlands › Riverside/)).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText(/^Code/)[0] as HTMLElement, {
      target: { value: '1002' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Name/)[0] as HTMLElement, {
      target: { value: 'Westbrook' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Address/)[0] as HTMLElement, {
      target: { value: 'Survey 88' },
    });
    fireEvent.click(screen.getByText('Create unit'));
    expect(await screen.findByText(message)).toBeTruthy();
    // A branch goes through the branch route, under the zone's company.
    expect(createBranch).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: id(1),
        parentUnitId: id(9),
        code: '1002',
        name: 'Westbrook',
        address: 'Survey 88',
        timeZone: 'Asia/Kolkata',
        activeFrom: '2026-11-21',
      }),
    );
  });

  it('offers no branch level without the branch grant', async () => {
    renderHierarchy(unitApi());
    fireEvent.click(await screen.findByText('New unit'));
    fireEvent.mouseDown(await screen.findByLabelText('Level'));
    expect((await screen.findAllByText('Division')).length).toBeGreaterThan(0);
    // The only "Branch" is the level of Eastfield assembly plant in the tree, not a level to pick.
    expect(screen.getAllByText('Branch')).toHaveLength(1);
    expect(screen.queryByLabelText(/^Address/)).toBeNull();
  });
});

describe('PICK-07 parent pickers', () => {
  async function openDrawer(api: UnitApi) {
    renderHierarchy(api, { canSave: true, canEdit: true, canCreateBranch: true });
    fireEvent.click(await screen.findByText('New unit'));
  }

  it('PICK-07 TC1 the drawer loads parents and sends the chosen one', async () => {
    const parentOptions = vi.fn(() => parentPage([parentRow(9, 'RIV', 'Riverside')]));
    const createBranch = vi.fn(unitApi().createBranch);
    await openDrawer(unitApi({ parentOptions, createBranch }));
    await waitFor(() => {
      expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', {});
    });
    openParentPicker();
    fireEvent.click(await screen.findByText('RIV · Riverside'));
    expect(await screen.findByText(/Demo Industries › Riverside/)).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText(/^Code/)[0] as HTMLElement, {
      target: { value: '1002' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Name/)[0] as HTMLElement, {
      target: { value: 'Westbrook' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Address/)[0] as HTMLElement, {
      target: { value: 'Survey 88' },
    });
    fireEvent.click(screen.getByText('Create unit'));
    await waitFor(() => {
      expect(createBranch).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: id(1), parentUnitId: id(9) }),
      );
    });
  });

  it('PICK-07 TC2 a typed search is sent and a level change starts again', async () => {
    const parentOptions = vi.fn(() => parentPage([parentRow(9, 'RIV', 'Riverside')]));
    await openDrawer(unitApi({ parentOptions }));
    const picker = openParentPicker();
    fireEvent.change(picker, { target: { value: 'riv' } });
    await waitFor(() => {
      expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', { search: 'riv' });
    });
    fireEvent.mouseDown(screen.getByLabelText('Level'));
    fireEvent.click(await screen.findByText('Zone'));
    await waitFor(() => {
      expect(parentOptions).toHaveBeenLastCalledWith('zone', '2026-11-21', {});
    });
  });

  it('PICK-07 TC3 Load more adds the next page without repeating a parent', async () => {
    const parentOptions = vi.fn((_level: string, _date: string, page: { pageToken?: string }) =>
      page.pageToken
        ? parentPage([parentRow(9, 'RIV', 'Riverside'), parentRow(10, 'OAK', 'Oakdale')])
        : parentPage([parentRow(9, 'RIV', 'Riverside')], 'next'),
    );
    await openDrawer(unitApi({ parentOptions }));
    openParentPicker();
    expect(await screen.findByText('RIV · Riverside')).toBeTruthy();
    fireEvent.click(screen.getByText('Load more'));
    await waitFor(() => {
      expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', { pageToken: 'next' });
    });
    await screen.findByText('OAK · Oakdale');
    expect(optionLabels()).toEqual(['RIV · Riverside', 'OAK · Oakdale']);
  });

  it('PICK-07 TC4 the move dialog reads the unit company and never lists its current parent', async () => {
    const parentOptions = vi.fn(() =>
      parentPage([
        { ...parentRow(2, 'PL', 'Food'), level: 'zone' as const },
        parentRow(9, 'RIV', 'Riverside'),
      ]),
    );
    renderHierarchy(unitApi({ parentOptions }));
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    fireEvent.click(await screen.findByText('Move'));
    await waitFor(() => {
      expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', { companyId: id(1) });
    });
    fireEvent.mouseDown(await screen.findByLabelText('New parent'));
    expect(await screen.findByText('RIV · Riverside')).toBeTruthy();
    expect(screen.queryByText('PL · Food')).toBeNull();
  });

  it('PICK-07 TC5 a chosen parent stays chosen when a later search leaves it out', async () => {
    const parentOptions = vi.fn((_level: string, _date: string, page: { search?: string }) =>
      page.search ? parentPage([]) : parentPage([parentRow(9, 'RIV', 'Riverside')]),
    );
    const createBranch = vi.fn(unitApi().createBranch);
    await openDrawer(unitApi({ parentOptions, createBranch }));
    const picker = openParentPicker();
    fireEvent.click(await screen.findByText('RIV · Riverside'));
    fireEvent.mouseDown(picker);
    fireEvent.change(picker, { target: { value: 'zzz' } });
    await waitFor(() => {
      expect(parentOptions).toHaveBeenCalledWith('branch', '2026-11-21', { search: 'zzz' });
    });
    expect(await screen.findByText(/Demo Industries › Riverside/)).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText(/^Code/)[0] as HTMLElement, {
      target: { value: '1002' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Name/)[0] as HTMLElement, {
      target: { value: 'Westbrook' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Address/)[0] as HTMLElement, {
      target: { value: 'Survey 88' },
    });
    fireEvent.click(screen.getByText('Create unit'));
    await waitFor(() => {
      expect(createBranch).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: id(1), parentUnitId: id(9) }),
      );
    });
  });

  it('PICK-07 TC5b a later pick wins over a search that fires after it', async () => {
    const move = vi.fn(unitApi().move);
    const parentOptions = vi.fn(() =>
      parentPage([parentRow(9, 'RIV', 'Riverside'), parentRow(10, 'OAK', 'Oakdale')]),
    );
    renderHierarchy(unitApi({ move, parentOptions }));
    fireEvent.click(await screen.findByText('Eastfield assembly plant'));
    fireEvent.click(await screen.findByText('Move'));
    const picker = await screen.findByLabelText('New parent');
    fireEvent.mouseDown(picker);
    await screen.findByText('RIV · Riverside');
    vi.useFakeTimers();
    try {
      fireEvent.change(picker, { target: { value: 'r' } });
      fireEvent.click(screen.getByText('RIV · Riverside'));
      fireEvent.mouseDown(picker);
      fireEvent.click(screen.getByText('OAK · Oakdale'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(screen.getByText('Move from 21 Nov 2026'));
    await waitFor(() => {
      expect(move).toHaveBeenCalledWith(id(3), expect.objectContaining({ parentId: id(10) }));
    });
  });

  it('PICK-07 TC6 a failed read shows the empty state with the level of the parent', async () => {
    const parentOptions = vi.fn(() => Promise.reject(new Error('offline')));
    await openDrawer(unitApi({ parentOptions }));
    expect(await screen.findByText('There is no active zone unit yet.')).toBeTruthy();
  });
});

describe('cost centre screen', () => {
  const centre: CostCentreData = {
    id: id(50),
    code: 'CC104',
    description: 'Assembly line operations',
    active: true,
    mustBeChosenOn: ['stock_issue'],
    mappings: [
      {
        id: id(51),
        unitId: id(3),
        level: 'branch',
        unitCode: '1003',
        unitName: 'Eastfield assembly plant',
        validFrom: '2024-04-01',
        validTo: null,
      },
    ],
    allMappings: [],
    version: 1,
    createdAt: '2024-04-01T00:00:00.000Z',
    updatedAt: '2024-04-01T00:00:00.000Z',
  };

  it('lists cost centres with their mapping and filters by level', async () => {
    const list = vi.fn(() => Promise.resolve({ asOf: '2026-11-21', rows: [centre], total: 1 }));
    const api: CostCentreApi = {
      list,
      get: () => Promise.resolve(centre),
      units: () => Promise.resolve(rows),
      create: () => Promise.resolve({ ok: true, data: centre }),
      update: () => Promise.resolve({ ok: true, data: centre }),
    };
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <CostCentreScreen api={api} canSave canEdit today="2026-11-21" />
      </UiKitProvider>,
    );
    expect(await screen.findByText('CC104')).toBeTruthy();
    expect(screen.getByText('Eastfield assembly plant')).toBeTruthy();
    expect(screen.getByText('stock_issue')).toBeTruthy();
    expect(screen.queryByText('Budget')).toBeNull();
    const search = document.getElementById('cost-centre-search');
    if (!search) {
      throw new Error('cost-centre-search field missing');
    }
    fireEvent.change(search, { target: { value: 'floor' } });
    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'floor' }));
    });
  });
});
