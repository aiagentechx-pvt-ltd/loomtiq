import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import {
  branchAlreadyExists,
  branchMoveSameCompany,
  type BranchData,
  type BranchCompanyOption,
} from '@loomtiq/contracts';
import { en, UiKitProvider } from '@loomtiq/ui/shell';
import {
  BranchForm,
  BranchList,
  MemoryBranchApi,
  type BranchApi,
  type BranchFormProps,
} from '@loomtiq/org/ui';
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
  exportCode: null,
  customsCode: null,
};

const metals: BranchCompanyOption = {
  id: '0199b2a0-7c31-7abc-8def-000000000010',
  code: 'METALS',
  name: 'Metals',
};

const packaging: BranchCompanyOption = {
  id: '0199b2a0-7c31-7abc-8def-000000000011',
  code: 'PACKAGING',
  name: 'Packaging',
};

const demo: BranchData = {
  id: '0199b2a0-7c31-7abc-8def-000000000021',
  code: 'DEMO',
  name: 'Main Branch',
  active: true,
  companyId: metals.id,
  companyCode: metals.code,
  companyName: metals.name,
  address: 'Export Processing Zone',
  latitude: 7.17,
  longitude: 79.88,
  timeZone: 'Asia/Kolkata',
  ...legal,
  legalCompany: legal,
  version: 1,
  createdAt: '2026-10-26T03:44:00.000Z',
  createdBy: 'dev@example.com',
  updatedAt: '2026-10-26T03:44:00.000Z',
  updatedBy: 'dev@example.com',
};

function renderList(api: BranchApi, companyId: string | null) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <BranchList
        api={api}
        canSave
        canEdit
        requireCompany
        companyId={companyId}
        companyOptions={[metals, packaging]}
        onCompanyChange={() => undefined}
        onEdit={() => undefined}
      />
    </UiKitProvider>,
  );
}

function renderBranch(props: Partial<BranchFormProps> = {}) {
  const companies = [metals, packaging];
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <BranchForm
        api={new MemoryBranchApi([demo], companies)}
        code={demo.code}
        canSave
        canEdit
        companyOptions={companies}
        {...props}
      />
    </UiKitProvider>,
  );
}

describe('branch screen', () => {
  it('uses the catalog sentence for a code that already exists', () => {
    expect(en['form.alreadyExists']).toBe(branchAlreadyExists);
    expect(en['branch.move.sameCompany']).toBe(branchMoveSameCompany);
    expect(en['branch.list.selectCompany']).toBe('Select a company');
  });

  it('asks for a company and does not load branches until one is chosen', async () => {
    const api = new MemoryBranchApi([demo], [metals, packaging]);
    const list = vi.spyOn(api, 'list');
    renderList(api, null);
    expect(await screen.findByText('Select a company')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Export Excel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export selected' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
  });

  it('loads one company from a single search-only call, with both tab counts', async () => {
    const api = new MemoryBranchApi([demo], [metals, packaging]);
    const list = vi.spyOn(api, 'list');
    function Harness() {
      const [companyId, setCompanyId] = useState<string | null>(null);
      return (
        <BranchList
          api={api}
          canSave
          canEdit
          requireCompany
          companyId={companyId}
          companyOptions={[metals, packaging]}
          onCompanyChange={setCompanyId}
          onEdit={() => undefined}
        />
      );
    }
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <Harness />
      </UiKitProvider>,
    );
    expect(list).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByText('METALS · Metals'));
    expect(
      await screen.findByRole('columnheader', { name: 'Registered company name' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Time zone' })).toBeInTheDocument();
    expect(screen.getByText('DEMO')).toBeInTheDocument();
    expect(screen.getByText('Metals')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Active 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Inactive 0' })).toBeInTheDocument();
    expect(document.querySelector('.ag-header-cell-filter-button, .ag-floating-filter')).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenLastCalledWith({
      status: 'active',
      search: '',
      page: 1,
      pageSize: 25,
      sortField: 'code',
      sortDirection: 'asc',
      companyId: metals.id,
    });
    expect(screen.queryByRole('button', { name: 'Where used' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    expect(await screen.findByText('Move to another company')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Where used' })).not.toBeInTheDocument();
  });

  it('rejects DEMO and demo as the same code', () => {
    const api = new MemoryBranchApi([], [metals]);
    const created = api.create({
      code: 'DEMO',
      name: 'North',
      companyId: metals.id,
      address: 'Zone',
      latitude: null,
      longitude: null,
      timeZone: 'Asia/Kolkata',
      ...legal,
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.data.code).toBe('DEMO');
    }
    const duplicate = api.create({
      code: 'demo',
      name: 'Other',
      companyId: metals.id,
      address: 'Zone',
      latitude: null,
      longitude: null,
      timeZone: 'Asia/Kolkata',
      ...legal,
      registeredName: 'Other Registered',
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.failure.fields?.[0]?.message).toBe('Already exists');
    }
  });

  it('warns before a move and keeps the confirm disabled until the code is typed', async () => {
    const api = new MemoryBranchApi([demo], [metals, packaging]);
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <BranchForm api={api} code="DEMO" canSave canEdit companyOptions={[metals, packaging]} />
      </UiKitProvider>,
    );
    expect(
      await screen.findByRole('button', { name: 'Move to another company' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move to another company' }));
    expect(
      await screen.findByText(
        'Main Branch and all of its data, including history, will belong to Packaging. Metals will no longer see the branch or any of its data.',
      ),
    ).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Move branch' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Branch code' }), {
      target: { value: 'DEMO' },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => {
      const loaded = api.get('DEMO');
      if (!loaded.ok || !loaded.data) {
        throw new Error('the branch should still load');
      }
      expect(loaded.data.companyId).toBe(packaging.id);
    });
  });

  it('#1736 TC1 offers no move while the branch has unsaved changes, and says why', async () => {
    renderBranch();
    const name = await screen.findByRole('textbox', { name: /^Name/ });
    const move = screen.getByRole('button', { name: 'Move to another company' });
    expect(screen.queryByText(en['branch.move.unsaved'])).toBeNull();

    fireEvent.change(name, { target: { value: 'Changed name' } });

    expect(await screen.findByText(en['branch.move.unsaved'])).toBeInTheDocument();
    expect(move).toBeDisabled();
    fireEvent.change(name, { target: { value: demo.name } });
    await waitFor(() => {
      expect(move).toBeEnabled();
    });
  });

  it('#1736 TC2 offers the move of a branch without changes', async () => {
    renderBranch();

    const move = await screen.findByRole('button', { name: 'Move to another company' });

    expect(move).toBeEnabled();
  });

  it.each([
    { from: 'the form', leaving: false },
    { from: 'the question', leaving: true },
  ])(
    '#1736 TC4 reports nothing when a save from $from ends after the user has left the branch',
    async ({ leaving }) => {
      const heard = {
        onSaved: vi.fn(),
        onDirtyChange: vi.fn(),
        onLeavingStay: vi.fn(),
        onLeavingLeave: vi.fn(),
      };
      const api: BranchApi = new MemoryBranchApi([demo], [metals, packaging]);
      const answer = api.update(demo.code, { ...demo, name: 'Changed name' });
      let answerSave: () => void = () => undefined;
      const update = vi.spyOn(api, 'update').mockReturnValue(
        new Promise((resolve) => {
          answerSave = () => {
            resolve(answer);
          };
        }),
      );
      const { unmount } = renderBranch({ ...heard, api, leaving });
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

  it('#1736 TC3 shows the marked field when the question is answered with Save', async () => {
    const heard = { onLeavingStay: vi.fn(), onLeavingLeave: vi.fn() };
    renderBranch({ ...heard, leaving: true });
    const question = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: '' } });

    fireEvent.click(within(question).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(heard.onLeavingStay).toHaveBeenCalledOnce();
    });
    expect(heard.onLeavingLeave).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Name/)).toBeInvalid();
  });
});
