import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import type { BranchCompanyOption, BranchData, CompanyData } from '@loomtiq/contracts';
import { MemoryBranchApi, MemoryCompanyApi, type CompanyApi } from '@loomtiq/org/ui';
import { App } from '../../App';
import type { MenuResponse } from '../../session/menu';
import { queryClient } from '../../session/query-client';
import { settleFile, settleGrid, stubGridViewport } from '../../test/grid-layout';
import { menuResponse } from '../../test/nav-labels';
import { signedInAnswers, stubAnswers } from '../../test/signed-in-answers';
import { isLeaveWarned } from '../lost-answer-fixtures';
import { webRoutes } from '../registry';
import { buildRoutes } from '../routes';

let branchApi: MemoryBranchApi;
let companyApi: CompanyApi;

vi.mock('@loomtiq/org/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/org/ui')>()),
  httpBranchApi: () => branchApi,
  httpCompanyApi: () => companyApi,
}));

const ORGANISATION = '/master-data/organisation';
const COMPANIES = `${ORGANISATION}/companies`;
const BRANCHES = `${ORGANISATION}/branches`;

const legal = {
  registeredName: 'Demo Mills Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};
const saved = {
  active: true,
  version: 1,
  createdAt: '2026-10-26T03:44:00.000Z',
  createdBy: 'dev@example.com',
  updatedAt: '2026-10-26T03:44:00.000Z',
  updatedBy: 'dev@example.com',
};
const legalCompany = { ...legal, exportCode: null, customsCode: null };
const company: CompanyData = {
  ...legal,
  ...saved,
  id: '0199b2a0-7c31-7abc-8def-000000000010',
  code: 'NORTH',
  name: 'North',
  legalCompany,
  activeBranchCount: 1,
  activeWarehouseCount: 0,
};
const companyOption: BranchCompanyOption = {
  id: company.id,
  code: company.code,
  name: company.name,
};
const branch: BranchData = {
  ...legalCompany,
  ...saved,
  id: '0199b2a0-7c31-7abc-8def-000000000021',
  code: 'MAIN',
  name: 'Main Branch',
  companyId: company.id,
  companyCode: company.code,
  companyName: company.name,
  address: 'Export Processing Zone',
  latitude: null,
  longitude: null,
  timeZone: 'Asia/Kolkata',
  legalCompany,
};

/** A corporate user who holds every right on companies and branches. */
const menu: MenuResponse = {
  ...menuResponse(
    ['organisation', 'company', 'branch'].map((screenName) => ({
      module: 'master-data',
      menu: screenName,
      actions: ['view', 'save', 'edit'],
    })),
  ),
  assignment: { level: 'corporate' },
};

function openAt(path: string) {
  const router = createMemoryRouter(buildRoutes(webRoutes), { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

/** Opens the branch by the list's own Edit, so that the page has moved once by itself. */
async function openBranchFromList() {
  const router = openAt(BRANCHES);
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /^Company/ }));
  fireEvent.click(await screen.findByTitle(/North/));
  fireEvent.click(await screen.findByRole('button', { name: /^Edit/ }));
  await screen.findByRole('textbox', { name: /^Name/ });
  return router;
}

async function fill(label: RegExp, value: string) {
  fireEvent.change(await screen.findByRole('textbox', { name: label }), { target: { value } });
}

async function fillNewCompany() {
  await fill(/^Code/, 'SOUTH');
  await fill(/^Name/, 'South');
  await fill(/^Registered name/, legal.registeredName);
  await fill(/^Registration/, legal.registrationNo);
  await fill(/^Tax/, legal.taxNo);
  await fill(/^Registered address/, legal.registeredAddress);
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

async function answerQuestion(name: string) {
  const question = await screen.findByRole('dialog', { name: 'Unsaved changes' });
  fireEvent.click(within(question).getByRole('button', { name }));
}

type OpenRouter = ReturnType<typeof openAt>;

async function expectPage(router: OpenRouter, path: string) {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });
  await waitFor(() => {
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });
}

beforeAll(() => {
  stubGridViewport();
});

beforeEach(() => {
  branchApi = new MemoryBranchApi([branch], [companyOption]);
  companyApi = new MemoryCompanyApi([company]);
  stubAnswers(signedInAnswers(menu));
});

afterEach(async () => {
  await settleGrid();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  queryClient.clear();
  localStorage.clear();
});

afterAll(async () => {
  await settleFile();
});

describe('unsaved changes of a branch or a company', () => {
  it('#1707 TC1 asks before a link leaves a changed branch that was opened from the list', async () => {
    const router = await openBranchFromList();
    await fill(/^Name/, 'Changed name');

    await router.navigate(ORGANISATION);
    await answerQuestion('Stay here');

    expect(router.state.location.pathname).toBe(`${BRANCHES}/MAIN`);
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Changed name');
  });

  it('#1707 TC2 opens a new company on its own page once it is saved', async () => {
    const router = openAt(`${COMPANIES}/new`);
    await fillNewCompany();

    press('Save');

    await expectPage(router, `${COMPANIES}/SOUTH`);
  });

  it('#1707 TC3 asks once when a new company is cancelled', async () => {
    const router = openAt(`${COMPANIES}/new`);
    await fill(/^Name/, 'South');

    press('Cancel');
    await answerQuestion('Discard');

    await expectPage(router, COMPANIES);
  });

  it('#1707 TC3 asks once when a changed branch is cancelled', async () => {
    const router = await openBranchFromList();
    await fill(/^Name/, 'Changed name');

    press('Cancel');
    await answerQuestion('Discard');

    await expectPage(router, BRANCHES);
    await router.navigate(ORGANISATION);
    await expectPage(router, ORGANISATION);
  });

  it('#1707 TC4 asks again for a branch that was saved once', async () => {
    const router = await openBranchFromList();
    await fill(/^Name/, 'Saved name');
    // The next change comes after the save has reached the screen, as it does for a user.
    await act(async () => {
      press('Save');
      await Promise.resolve();
    });
    expect(branchApi.get('MAIN')).toMatchObject({ ['data']: { name: 'Saved name' } });
    await fill(/^Name/, 'Changed again');
    // After a save, the form checks a field before it reports the change, which takes a moment.
    await waitFor(() => {
      expect(isLeaveWarned()).toBe(true);
    });

    await router.navigate(ORGANISATION);
    await answerQuestion('Discard');

    await expectPage(router, ORGANISATION);
  });

  it('#1707 TC2 goes on to the asked page when the question is answered with Save', async () => {
    const router = openAt(`${COMPANIES}/new`);
    await fillNewCompany();

    await router.navigate(ORGANISATION);
    await answerQuestion('Save');

    await expectPage(router, ORGANISATION);
    expect(companyApi.get('SOUTH')).toMatchObject({ ['data']: { name: 'South' } });
  });

  it('#1707 TC2 goes on to the asked page when a link is pressed while a new company is saved', async () => {
    const createCompany = companyApi.create.bind(companyApi);
    let answerSave: () => void = () => undefined;
    vi.spyOn(companyApi, 'create').mockImplementation(
      (body) =>
        new Promise((resolve) => {
          answerSave = () => {
            resolve(createCompany(body));
          };
        }),
    );
    const router = openAt(`${COMPANIES}/new`);
    await fillNewCompany();
    press('Save');
    await waitFor(() => {
      expect(companyApi.create).toHaveBeenCalledOnce();
    });
    await router.navigate(ORGANISATION);
    await screen.findByRole('dialog', { name: 'Unsaved changes' });

    answerSave();

    await expectPage(router, ORGANISATION);
  });

  it('#1707 TC3 starts with an empty form after Back and Discard', async () => {
    const router = openAt(`${COMPANIES}/new`);
    await fillNewCompany();
    press('Save');
    await expectPage(router, `${COMPANIES}/SOUTH`);
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /^Code/ })).toHaveAttribute('readonly');
    });
    await fill(/^Name/, 'Changed name');

    await router.navigate(-1);
    await answerQuestion('Discard');

    await expectPage(router, `${COMPANIES}/new`);
    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveValue('');
  });
});
