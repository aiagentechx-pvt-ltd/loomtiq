import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  companyAlreadyExists,
  type CompanyData,
  type CompanyWhereUsedItem,
} from '@loomtiq/contracts';
import { en, UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryCompanyApi, CompanyForm, CompanyList, type CompanyApi } from '@loomtiq/org/ui';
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

const legal = {
  registeredName: 'Demo Textiles (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

const demo: CompanyData = {
  id: '0199b2a0-7c31-7abc-8def-000000000001',
  code: 'Demo',
  name: 'North',
  active: true,
  registeredName: legal.registeredName,
  registrationNo: legal.registrationNo,
  taxNo: legal.taxNo,
  registeredAddress: legal.registeredAddress,
  legalCompany: { ...legal, exportCode: null, customsCode: null },
  activeBranchCount: 1,
  activeWarehouseCount: 0,
  version: 1,
  createdAt: '2026-10-26T03:44:00.000Z',
  createdBy: 'dev@example.com',
  updatedAt: '2026-10-26T03:44:00.000Z',
  updatedBy: 'dev@example.com',
};

const branch: CompanyWhereUsedItem = {
  key: `${demo.id}:org.active-branch:branch-1`,
  kind: 'branch',
  code: 'F1',
  name: 'Main Branch',
};

function renderForm(api: CompanyApi, manage: boolean, code: string | null) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <CompanyForm api={api} code={code} canSave={manage} canEdit={manage} />
    </UiKitProvider>,
  );
}

describe('Company screen', () => {
  it('uses the catalog sentence for a code that already exists', () => {
    expect(en['form.alreadyExists']).toBe(companyAlreadyExists);
  });

  it('starts empty and summarises a blank save', async () => {
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <CompanyList
          api={new MemoryCompanyApi()}
          canSave
          canEdit
          organisationName="Northwind"
          onEdit={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(await screen.findByText('No companies yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New company' })).toBeInTheDocument();
    expect(screen.getByText('Shared across Northwind')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export selected' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();

    renderForm(new MemoryCompanyApi(), true, null);
    const save = screen.getAllByRole('button', { name: 'Save' })[0];
    if (!save) {
      throw new Error('Save is missing');
    }
    fireEvent.click(save);
    expect(await screen.findByText('Please fix the highlighted fields.')).toBeInTheDocument();
  });

  it('stores the code as typed and rejects the same code in another case', async () => {
    const api = new MemoryCompanyApi();
    renderForm(api, true, null);
    fireEvent.change(await screen.findByRole('textbox', { name: /^Code/ }), {
      target: { value: 'Demo' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), {
      target: { value: 'North' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Registered name/ }), {
      target: { value: legal.registeredName },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Registration no/ }), {
      target: { value: legal.registrationNo },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Tax/ }), {
      target: { value: legal.taxNo },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Registered address/ }), {
      target: { value: legal.registeredAddress },
    });
    expect(screen.getByRole('textbox', { name: /^Code/ })).toHaveValue('Demo');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('textbox', { name: /^Code/ })).toHaveValue('Demo');
    expect(screen.getByRole('textbox', { name: /^Code/ })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();

    const duplicate = api.create({ code: 'DEMO', name: 'Other', ...legal });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.failure.fields?.[0]?.message).toBe('Already exists');
    }
    const kept = api.get('demo');
    expect(kept.ok && kept.data?.code).toBe('Demo');
    const sameName = api.create({
      code: 'N2',
      name: 'north',
      ...legal,
      registeredName: 'Other Co',
    });
    expect(sameName.ok).toBe(true);
    if (sameName.ok) {
      expect(sameName.data.name).toBe('north');
    }
  });

  it('keeps an existing code read-only and hides history', async () => {
    renderForm(new MemoryCompanyApi([demo]), true, 'demo');
    expect(await screen.findByRole('textbox', { name: /^Code/ })).toHaveValue('Demo');
    expect(screen.getByRole('textbox', { name: /^Code/ })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
  });

  it('opens a view-only record without Save', async () => {
    renderForm(new MemoryCompanyApi([demo]), false, 'Demo');
    expect(await screen.findByText('You can view this record.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
  });

  it.each([
    { from: 'the form', leaving: false },
    { from: 'the question', leaving: true },
  ])(
    '#1736 TC4 reports nothing when a save from $from ends after the user has left the company',
    async ({ leaving }) => {
      const heard = {
        onSaved: vi.fn(),
        onDirtyChange: vi.fn(),
        onLeavingStay: vi.fn(),
        onLeavingLeave: vi.fn(),
      };
      const api: CompanyApi = new MemoryCompanyApi([demo]);
      const answer = api.update('Demo', { ...demo, name: 'Changed name' });
      let answerSave: () => void = () => undefined;
      const update = vi.spyOn(api, 'update').mockReturnValue(
        new Promise((resolve) => {
          answerSave = () => {
            resolve(answer);
          };
        }),
      );
      const { unmount } = render(
        <UiKitProvider timeZone="Asia/Kolkata">
          <CompanyForm api={api} code="Demo" canSave canEdit leaving={leaving} {...heard} />
        </UiKitProvider>,
      );
      fireEvent.change(await screen.findByLabelText(/^Name/), {
        target: { value: 'Changed name' },
      });
      const place = leaving
        ? within(await screen.findByRole('dialog', { name: 'Unsaved changes' }))
        : screen;
      fireEvent.click(place.getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(update).toHaveBeenCalledOnce();
      });
      unmount();
      heard.onDirtyChange.mockClear();

      await act(async () => {
        answerSave();
        await Promise.resolve();
      });

      expect(heard.onSaved).not.toHaveBeenCalled();
      expect(heard.onDirtyChange).not.toHaveBeenCalled();
      expect(heard.onLeavingStay).not.toHaveBeenCalled();
      expect(heard.onLeavingLeave).not.toHaveBeenCalled();
    },
  );

  it('shows where-used and does not deactivate a company that still has a branch', async () => {
    const api = new MemoryCompanyApi([demo], { Demo: [branch] });
    let statusCalls = 0;
    const guarded: CompanyApi = {
      list: (query) => api.list(query),
      get: (code) => api.get(code),
      create: (body) => api.create(body),
      update: (code, body) => api.update(code, body),
      setStatus: (code, body) => {
        statusCalls += 1;
        return api.setStatus(code, body);
      },
      whereUsed: (code) => api.whereUsed(code),
    };
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <CompanyList
          api={guarded}
          canSave
          canEdit
          organisationName="Northwind"
          onEdit={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(await screen.findByText('Demo')).toBeInTheDocument();
    const boxes = screen.getAllByRole('checkbox');
    const rowBox = boxes[boxes.length - 1];
    if (!rowBox) {
      throw new Error('the row checkbox is missing');
    }
    fireEvent.click(rowBox);
    expect(await screen.findByText('1 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(
      await screen.findByText(
        'North has active branches or warehouses. Deactivate is blocked until they are inactive.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Branch F1 · Main Branch')).toBeInTheDocument();
    await waitFor(() => {
      expect(statusCalls).toBe(0);
    });
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
  });

  it('loads both tab counts from one search-only call and sorts on the server', async () => {
    const inactive = {
      ...demo,
      id: '0199b2a0-7c31-7abc-8def-000000000002',
      code: 'Zed',
      name: 'South',
      active: false,
    };
    const api = new MemoryCompanyApi([demo, inactive]);
    const list = vi.spyOn(api, 'list');
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <CompanyList
          api={api}
          canSave
          canEdit
          organisationName="Northwind"
          onEdit={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(await screen.findByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Active branches' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Active warehouses' })).toBeInTheDocument();
    // The headers draw before the first page arrives, so wait for its counts and row.
    expect(await screen.findByRole('tab', { name: 'Active 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Inactive 1' })).toBeInTheDocument();
    expect(await screen.findByText('Demo')).toBeInTheDocument();
    expect(screen.queryByText('Zed')).not.toBeInTheDocument();
    expect(document.querySelector('.ag-header-cell-filter-button, .ag-floating-filter')).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenLastCalledWith({
      status: 'active',
      search: '',
      page: 1,
      pageSize: 25,
      sortField: 'code',
      sortDirection: 'asc',
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Inactive 1' }));
    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'inactive', page: 1 }),
      );
    });
    expect(await screen.findByText('Zed')).toBeInTheDocument();

    const nameHeader = screen.getByRole('columnheader', { name: 'Name' });
    nameHeader.focus();
    // Header click sorting does not fire from a synthetic click in jsdom. Enter does.
    fireEvent.keyDown(nameHeader, { key: 'Enter' });
    await waitFor(() => {
      expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    });
    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortField: 'name', sortDirection: 'asc', status: 'inactive' }),
      );
    });
  });

  it('shows the load error and retries the same query', async () => {
    const api = new MemoryCompanyApi([demo]);
    const list = vi.spyOn(api, 'list').mockRejectedValueOnce(new Error('offline'));
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <CompanyList
          api={api}
          canSave={false}
          canEdit={false}
          organisationName="Northwind"
          onEdit={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(
      await screen.findByText(
        'Companies could not be loaded. Check the connection and try again. Nothing was changed.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Demo')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New company' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
