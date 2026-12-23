import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ownEmploymentSource, type EmployeeData, type EmployeeOptions } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  EmployeeDrawer,
  EmployeeList,
  MemoryEmployeeApi,
  type EmployeeDrawerCan,
  type EmployeeListCan,
} from '@loomtiq/workforce/ui';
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

const company = '0199b2a0-7c31-7abc-8def-000000000010';
const riverside = '0199b2a0-7c31-7abc-8def-000000000021';
const lakeside = '0199b2a0-7c31-7abc-8def-000000000022';

const options: EmployeeOptions = {
  companies: [{ id: company, code: 'FOOD', name: 'Food' }],
  branches: [
    { id: riverside, code: '1001', name: 'Riverside plant', companyId: company },
    { id: lakeside, code: '1002', name: 'Lakeside plant', companyId: company },
  ],
};

function employee(over: Partial<EmployeeData>): EmployeeData {
  return {
    id: '0199b2a0-7c31-7abc-8def-0000000000a1',
    code: '104382',
    fullName: 'Priya Nair',
    designation: 'Plant manager',
    dateOfJoining: '2024-04-01',
    workEmail: null,
    mobile: null,
    companyId: company,
    homeBranchId: riverside,
    status: 'active',
    statusReason: null,
    statusEffectiveOn: null,
    source: ownEmploymentSource,
    externalRef: null,
    separation: null,
    accessRequest: null,
    exitPolicy: 'manual',
    version: 1,
    createdAt: '2026-10-26T03:44:00.000Z',
    createdBy: 'admin@example.com',
    updatedAt: '2026-10-26T03:44:00.000Z',
    updatedBy: 'admin@example.com',
    ...over,
  };
}

const priya = employee({});
const rohit = employee({
  id: '0199b2a0-7c31-7abc-8def-0000000000a2',
  code: '102298',
  fullName: 'Rohit Pawar',
  designation: 'Mill supervisor',
  homeBranchId: lakeside,
  separation: {
    id: '0199b2a0-7c31-7abc-8def-0000000000b1',
    lastWorkingDay: '2026-11-15',
    reason: 'resigned',
    remarks: '',
    state: 'approved',
    approvedBy: 'Neha Kapoor',
    approvedAt: '2026-11-15T08:50:00.000Z',
    fnfStatus: 'pending',
    fnfSettledOn: null,
    fnfReference: null,
    version: 3,
  },
  accessRequest: {
    id: '0199b2a0-7c31-7abc-8def-0000000000c1',
    state: 'open',
    requestedBy: 'Neha Kapoor',
    requestedAt: '2026-11-01T04:00:00.000Z',
    note: 'Branch user, Lakeside',
    version: 1,
  },
});

/** The toolbar label around a filter, which also holds its chosen value. */
function filterField(name: string): HTMLElement {
  const field = screen.getByRole('combobox', { name }).closest('label');
  if (!field) {
    throw new Error(`No label around the ${name} filter`);
  }
  return field;
}

const canAll: EmployeeListCan = { create: true, edit: true, status: true, separationView: true };

function renderList(
  api: MemoryEmployeeApi,
  can: EmployeeListCan = canAll,
  listOptions: EmployeeOptions = options,
) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <EmployeeList api={api} options={listOptions} can={can} onOpen={() => undefined} />
    </UiKitProvider>,
  );
}

describe('employee list', () => {
  it('shows code, name, designation, home branch, and the status, settlement and access chips', async () => {
    const api = new MemoryEmployeeApi([priya, rohit], options);
    renderList(api);
    expect(await screen.findByText('104382')).toBeInTheDocument();
    expect(screen.getByText('Priya Nair')).toBeInTheDocument();
    expect(screen.getByText('Plant manager')).toBeInTheDocument();
    expect(screen.getByText('1001 · Riverside plant')).toBeInTheDocument();
    expect(screen.getByText('1002 · Lakeside plant')).toBeInTheDocument();
    // The grid draws its chip cells after its text cells, so wait for them.
    expect((await screen.findAllByText('Active')).length).toBeGreaterThan(0);
    expect(await screen.findByText('FNF pending')).toBeInTheDocument();
    expect(await screen.findByText('Access requested')).toBeInTheDocument();
  });

  it('searches by name', async () => {
    const api = new MemoryEmployeeApi([priya, rohit], options);
    renderList(api);
    await screen.findByText('104382');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: 'rohit' },
    });
    await waitFor(() => {
      expect(screen.queryByText('Priya Nair')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Rohit Pawar')).toBeInTheDocument();
  });

  it('hints that search covers code, name and designation', async () => {
    renderList(new MemoryEmployeeApi([priya], options));
    expect(await screen.findByRole('textbox', { name: 'Search' })).toHaveAttribute(
      'placeholder',
      'Search code, name, designation',
    );
  });

  it('shows labelled filters in the list toolbar', async () => {
    renderList(new MemoryEmployeeApi([priya, rohit], options));
    await screen.findByText('104382');
    const toolbar = document.querySelector('.lq-list-toolbar');
    for (const name of ['Company', 'Home branch', 'Settlement', 'Access']) {
      expect(toolbar).toContainElement(screen.getByRole('combobox', { name }));
      expect(within(toolbar as HTMLElement).getByText(name)).toBeVisible();
    }
  });

  it('says no employees match a filter, and clears it', async () => {
    renderList(new MemoryEmployeeApi([priya, rohit], options));
    await screen.findByText('104382');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Settlement' }));
    fireEvent.click(await screen.findByText('FNF settled'));
    expect(await screen.findByText('No employees match these filters')).toBeInTheDocument();
    expect(screen.queryByText('No employees yet')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(await screen.findByText('Priya Nair')).toBeInTheDocument();
    expect(screen.getByText('Rohit Pawar')).toBeInTheDocument();
    expect(filterField('Settlement')).toHaveTextContent('All settlements');
  });

  it('narrows the branches to the chosen company and filters by it', async () => {
    const metals = '0199b2a0-7c31-7abc-8def-000000000011';
    const northgate = '0199b2a0-7c31-7abc-8def-000000000031';
    const oakdale = '0199b2a0-7c31-7abc-8def-000000000023';
    const twoCompanies: EmployeeOptions = {
      companies: [...options.companies, { id: metals, code: 'METALS', name: 'Metals' }],
      branches: [
        ...options.branches,
        { id: oakdale, code: '1003', name: 'Oakdale dyeing unit', companyId: company },
        { id: northgate, code: '2001', name: 'Northgate spinning mill', companyId: metals },
      ],
    };
    const sanjay = employee({
      id: '0199b2a0-7c31-7abc-8def-0000000000a3',
      code: '200101',
      fullName: 'Sanjay Kulkarni',
      companyId: metals,
      homeBranchId: northgate,
    });
    renderList(new MemoryEmployeeApi([priya, rohit, sanjay], twoCompanies), canAll, twoCompanies);
    await screen.findByText('Sanjay Kulkarni');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Home branch' }));
    fireEvent.click(await screen.findByText('1003 · Oakdale dyeing unit'));
    expect(await screen.findByText('No employees match these filters')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByText('METALS · Metals'));
    expect(await screen.findByText('Sanjay Kulkarni')).toBeInTheDocument();
    expect(screen.queryByText('Priya Nair')).not.toBeInTheDocument();
    expect(filterField('Home branch')).toHaveTextContent('All branches');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Home branch' }));
    expect(await screen.findAllByText('2001 · Northgate spinning mill')).toHaveLength(2);
    expect(screen.queryByText('1003 · Oakdale dyeing unit')).not.toBeInTheDocument();
    expect(screen.queryByText('1002 · Lakeside plant')).not.toBeInTheDocument();
  });

  it('makes an employee inactive with a reason, and explains the exit policy', async () => {
    const api = new MemoryEmployeeApi([priya], options);
    renderList(api);
    await screen.findByText('104382');
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    fireEvent.click(await screen.findByText('Make inactive'));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(/Exit policy: manual\. Status changes only when an administrator/),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make inactive' }));
    expect(await within(dialog).findByText('Reason is required.')).toBeInTheDocument();
    expect(api.calls).not.toContain('setStatus');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'Left the company' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make inactive' }));
    expect(await screen.findByText('Priya Nair is now inactive.')).toBeInTheDocument();
    expect(api.calls).toContain('setStatus');
    expect(api.get('104382')).toMatchObject({
      data: { status: 'inactive', statusReason: 'Left the company' },
    });
  });

  it('hides the status and access actions from someone who may not use them', async () => {
    const api = new MemoryEmployeeApi([priya], options);
    renderList(api, { create: false, edit: false, status: false, separationView: false });
    await screen.findByText('104382');
    // A menu with nothing in it is not offered.
    expect(screen.queryByRole('button', { name: 'Row actions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Make inactive')).not.toBeInTheDocument();
    expect(screen.queryByText('Request access')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New employee' })).not.toBeInTheDocument();
  });

  it('requests access with a note', async () => {
    const api = new MemoryEmployeeApi([priya], options);
    renderList(api);
    await screen.findByText('104382');
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    fireEvent.click(await screen.findByText('Request access'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request access' }));
    expect(await within(dialog).findByText('Note is required.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Intended roles and branches/ }), {
      target: { value: 'Plant manager, Riverside plant' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request access' }));
    expect(await screen.findByText('Access requested for Priya Nair.')).toBeInTheDocument();
    expect(api.get('104382')).toMatchObject({
      data: { accessRequest: { state: 'open', note: 'Plant manager, Riverside plant' } },
    });
  });
});

const drawerCan: EmployeeDrawerCan = {
  save: true,
  edit: true,
  status: true,
  separationView: true,
  separationSave: true,
  separationApprove: true,
};

function renderDrawer(api: MemoryEmployeeApi, code: string | null, can = drawerCan) {
  const onChanged = vi.fn();
  const onClose = vi.fn();
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <EmployeeDrawer
        api={api}
        code={code}
        options={options}
        can={can}
        onChanged={onChanged}
        onClose={onClose}
      />
    </UiKitProvider>,
  );
  return { onChanged, onClose };
}

describe('employee drawer', () => {
  it('asks for the required fields before it creates an employee', async () => {
    const api = new MemoryEmployeeApi([], options);
    renderDrawer(api, null);
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Employee code is required.')).toBeInTheDocument();
    expect(screen.getByText('Full name is required.')).toBeInTheDocument();
    expect(screen.getByText('Designation is required.')).toBeInTheDocument();
    expect(api.calls).not.toContain('create');
  });

  it('shows an existing employee with a read-only code and the separation section', async () => {
    const api = new MemoryEmployeeApi([rohit], options);
    renderDrawer(api, '102298');
    expect(await screen.findByDisplayValue('Rohit Pawar')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Employee code' })).toHaveAttribute('readonly');
    expect(screen.getByText(/Approved by Neha Kapoor/)).toBeInTheDocument();
    expect(screen.getByText('FNF pending')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record settlement' })).toBeInTheDocument();
    expect(screen.getByText('Access requested')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeInTheDocument();
  });

  it('asks for the settlement date before it records settlement', async () => {
    const api = new MemoryEmployeeApi([rohit], options);
    const { onChanged } = renderDrawer(api, '102298');
    await screen.findByDisplayValue('Rohit Pawar');
    fireEvent.change(screen.getByRole('textbox', { name: /Settlement reference/ }), {
      target: { value: 'FNF-2026-77' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record settlement' }));
    expect(await screen.findByText('Enter a date.')).toBeInTheDocument();
    expect(api.calls).not.toContain('settleFnf');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('does not offer the separation form without the permission', async () => {
    const api = new MemoryEmployeeApi([priya], options);
    renderDrawer(api, '104382', {
      ...drawerCan,
      separationView: false,
      separationSave: false,
      separationApprove: false,
    });
    await screen.findByDisplayValue('Priya Nair');
    expect(screen.queryByText('Separation and full-and-final settlement')).not.toBeInTheDocument();
  });
});
