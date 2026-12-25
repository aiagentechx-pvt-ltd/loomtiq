import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import type { ScopeAssignment } from '../../session/menu';
import {
  MemoryItemApi,
  sampleDefinitions,
  sampleItem,
  sampleItems,
  sampleUnits,
  sampleVariant,
} from '@loomtiq/master-data/ui';
import { App } from '../../App';
import { queryClient } from '../../session/query-client';
import { menuResponse, navigationLabels } from '../../test/nav-labels';
import { utcWorkingContext } from '../../test/working-context';
import { webRoutes } from '../registry';
import { buildRoutes } from '../routes';

let itemApi: MemoryItemApi;

vi.mock('@loomtiq/master-data/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/master-data/ui')>()),
  httpItemApi: () => itemApi,
}));

const ITEMS_LINK = 'Master data / Items and units';
const LIST = '/master-data/items';
const firstItem = sampleItem(1);
const itemPath = `${LIST}/${firstItem.id}`;
const unitRows = sampleUnits.map((unit) => ({
  ...unit,
  name: 'Kilogram',
  standardCode: 'KGM',
  dimension: 'mass',
  decimals: 3,
}));

function itemGrant(...actions: string[]) {
  return [
    { module: 'master-data', menu: 'item', actions },
    { module: 'master-data', menu: 'organisation', actions: ['view'] },
  ];
}

interface SignedIn {
  actions: string[];
  assignment?: ScopeAssignment;
}

/** The server's answers for a signed-in user with these rights on items. */
function answerAs({ actions, assignment = { level: 'corporate' } }: SignedIn) {
  const answers: Record<string, unknown> = {
    '/auth/menu': { ...menuResponse(itemGrant(...actions)), assignment },
    '/auth/session': {
      ['data']: {
        state: 'active',
        idleLimitSeconds: 300,
        warnAtSeconds: 240,
        absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
        keepSignedIn: false,
      },
    },
    '/auth/context': { ['data']: utcWorkingContext },
    '/master-data/reference/lookups/units': {
      ['data']: { rows: unitRows, total: unitRows.length, page: 1, pageSize: 100 },
    },
  };
  vi.stubGlobal('fetch', async (url: RequestInfo | URL) => {
    const [path = ''] = String(url).split('?');
    return path in answers
      ? Response.json(answers[path])
      : Response.json({ code: 'AUTH-001' }, { status: 401 });
  });
}

function openAt(path: string, user: SignedIn) {
  answerAs(user);
  const router = createMemoryRouter(buildRoutes(webRoutes), { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

beforeEach(() => {
  itemApi = new MemoryItemApi(sampleItems, sampleDefinitions, [sampleVariant(1)]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  queryClient.clear();
  localStorage.clear();
});

const everyRight: SignedIn = { actions: ['view', 'save', 'edit'] };
const viewOnly: SignedIn = { actions: ['view'] };

describe('item pages', () => {
  it('#1474 TC1 shows the Items link and the list to a user who may view items', async () => {
    expect(navigationLabels(itemGrant('view'))).toContain(ITEMS_LINK);

    openAt(LIST, viewOnly);

    expect(await screen.findByText(firstItem.code)).toBeInTheDocument();
  });

  it('#1474 TC1 refuses a user who may not view items, and shows no link', async () => {
    expect(navigationLabels(itemGrant())).not.toContain(ITEMS_LINK);

    openAt(LIST, { actions: [] });

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#1474 TC2 offers New item and Import items only to a user who may save', async () => {
    openAt(LIST, { actions: ['view', 'save'] });
    expect(await screen.findByRole('button', { name: 'New item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import items' })).toBeInTheDocument();
    cleanup();

    openAt(LIST, viewOnly);
    expect(await screen.findByText(firstItem.code)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New item' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import items' })).toBeNull();
  });

  it('#1474 TC2 lets a user who may edit, but not save, change the item only', async () => {
    openAt(itemPath, { actions: ['view', 'edit'] });

    expect(await screen.findByRole('table', { name: 'Variants' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: /^Name/ })).not.toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New variant' })).toBeNull();
  });

  it('#1474 TC2 lets a user who may save, but not edit, add a variant only', async () => {
    openAt(itemPath, { actions: ['view', 'save'] });

    expect(await screen.findByRole('button', { name: 'New variant' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('#1474 TC2 gives a view-only user no controls on an item', async () => {
    openAt(itemPath, viewOnly);

    expect(await screen.findByRole('table', { name: 'Variants' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New variant' })).toBeNull();
  });

  it('#1474 TC2 opens the import only to a user who may save', async () => {
    openAt(`${LIST}/import`, { actions: ['view', 'save'] });
    expect(await screen.findByRole('link', { name: 'Download template' })).toBeInTheDocument();
    cleanup();

    openAt(`${LIST}/import`, { actions: ['view', 'edit'] });
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it.each([LIST, itemPath, `${LIST}/import`])(
    '#1474 TC3 refuses a branch user at %s',
    async (path) => {
      openAt(path, { ...everyRight, assignment: { level: 'branch', branchId: 'branch-a' } });

      expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    },
  );

  it.each([LIST, itemPath, `${LIST}/import`])(
    '#1474 TC3 refuses a company user at %s',
    async (path) => {
      openAt(path, { ...everyRight, assignment: { level: 'company', companyId: 'company-a' } });

      expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    },
  );

  it('#1474 TC5 asks before a link leaves unsaved changes, and stays or leaves as told', async () => {
    const router = openAt(itemPath, everyRight);
    await renameItem('Changed name');

    await router.navigate('/master-data/organisation');
    const question = await unsavedQuestion();
    expect(router.state.location.pathname).toBe(itemPath);
    fireEvent.click(within(question).getByRole('button', { name: 'Stay here' }));
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Changed name');

    await router.navigate(LIST);
    fireEvent.click(await discardButton());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(LIST);
    });
  });

  it('#1474 TC5 still asks after the item was saved once', async () => {
    const router = openAt(itemPath, everyRight);
    await renameItem('Saved name');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => {
      expect((await itemApi.get(firstItem.id))?.name).toBe('Saved name');
    });
    await renameItem('Changed again');

    await router.navigate(LIST);

    expect(await unsavedQuestion()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(itemPath);
  });

  it('#1474 TC5 asks for the open variant first, then for the item', async () => {
    const router = openAt(itemPath, everyRight);
    await renameItem('Changed name');
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /^Label/ }), {
      target: { value: 'Unsaved label' },
    });

    await router.navigate(LIST);
    fireEvent.click(await discardButton());
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: /^Label/ })).toBeNull();
    });
    expect(router.state.location.pathname).toBe(itemPath);
    fireEvent.click(await discardButton());

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(LIST);
    });
  });

  it('#1474 TC5 keeps a variant being typed when the save of the item ends', async () => {
    const router = openAt(itemPath, everyRight);
    await renameItem('Changed name');
    const answerSave = holdItemSave();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    const label = await screen.findByRole('textbox', { name: /^Label/ });
    fireEvent.change(label, { target: { value: 'Typed meanwhile' } });

    await answerSave();

    expect(screen.getByRole('textbox', { name: /^Label/ })).toHaveValue('Typed meanwhile');
    await router.navigate(LIST);
    expect(await discardButton()).toBeInTheDocument();
  });

  it('#1474 TC5 asks for what was typed while the item was being saved', async () => {
    const router = openAt(itemPath, everyRight);
    await renameItem('Changed name');
    const answerSave = holdItemSave();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), {
      target: { value: 'Typed meanwhile' },
    });

    await answerSave();
    await router.navigate(LIST);

    expect(await discardButton()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(itemPath);
  });

  it('#1474 opens a new item on its own page once it is saved', async () => {
    const router = openAt(`${LIST}/new`, everyRight);
    await renameItem('New item');
    fireEvent.change(screen.getByRole('textbox', { name: /^Code/ }), {
      target: { value: 'NEW-1' },
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Base unit/ }));
    fireEvent.click(await screen.findByTitle('KG'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'New variant' })).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/items\/[0-9a-f-]{36}$/);
  });
});

/** Holds the answer of the next item save until the returned function is called. */
function holdItemSave(): () => Promise<void> {
  const update = itemApi.update.bind(itemApi);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(itemApi, 'update').mockImplementationOnce(async (...change) => {
    await held;
    return update(...change);
  });
  return () =>
    act(async () => {
      release();
      await held;
    });
}

async function renameItem(name: string) {
  const field = await screen.findByRole('textbox', { name: /^Name/ });
  await waitFor(() => {
    expect(field).toBeEnabled();
  });
  fireEvent.change(field, { target: { value: name } });
}

/** The dialog that asks about unsaved changes. */
async function unsavedQuestion(): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: 'Unsaved changes' });
}

async function discardButton(): Promise<HTMLElement> {
  // antd gives an open drawer and the question one title id, so the question has no name of its own.
  return screen.findByRole('button', { name: 'Discard' });
}
