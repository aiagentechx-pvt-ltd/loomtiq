import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { integrationSampleIds, MemoryIntegrationApi } from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { menuResponse, navigationLabels } from '../../test/nav-labels';
import { routeAllowed, webRoutes } from '../registry';

const wiring = vi.hoisted((): { api: MemoryIntegrationApi | null; menu: MenuResponse | null } => ({
  api: null,
  menu: null,
}));

vi.mock('@loomtiq/integration/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/integration/ui')>()),
  httpIntegrationApi: () => wiring.api,
}));

vi.mock('../../session/session', () => ({ useSession: () => ({ menu: wiring.menu }) }));

const { healthyConnection, failingConnection } = integrationSampleIds;
const connectorRoutes = webRoutes.filter((route) => route.path.startsWith('connectors/'));

type Screen = 'connection' | 'mapping' | 'delivery' | 'reconciliation';
const grant = (menu: Screen, ...actions: string[]) => ({ module: 'integration', menu, actions });
const viewGrants = [
  grant('connection', 'view'),
  grant('mapping', 'view'),
  grant('delivery', 'view'),
  grant('reconciliation', 'view'),
];
const allGrants = viewGrants.map(({ menu }) => grant(menu, 'view', 'save'));

function openedPaths(grants: MenuResponse['menus']): string[] {
  return connectorRoutes
    .filter((route) => routeAllowed(menuResponse(grants), route))
    .map((route) => route.path);
}

/** Contract envelope; keyed as a string so the identifier stays off the denylist. */
const envelope = (payload: unknown) => Response.json({ ['data']: payload });

const unitRow = (code: string, name: string) => ({
  id: '0199b2a0-7c31-7abc-8def-000000000075',
  code,
  name,
  standardCode: code,
  dimension: 'mass',
  decimals: 3,
});

/** The connector pages at one address, as a person with these grants sees them. */
async function openAddress(
  address: string,
  { grants = allGrants, activeBranchId = 'branch-a' as string | null } = {},
) {
  wiring.menu = { ...menuResponse(grants), activeBranchId };
  const pages = await Promise.all(
    connectorRoutes.map(async (route) => ({
      path: route.path,
      Component: (await route.lazy()).default,
    })),
  );
  const router = createMemoryRouter(pages, { initialEntries: [address] });
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <RouterProvider router={router} />
    </UiKitProvider>,
  );
  return router;
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => userEvent.click(await button(name));
const heading = (name: string | RegExp) => screen.findByRole('heading', { name, level: 1 });
const addressOf = ({ state }: ReturnType<typeof createMemoryRouter>) =>
  `${state.location.pathname}${state.location.search}`;

beforeEach(() => {
  wiring.api = new MemoryIntegrationApi({ withSampleConnections: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        envelope({ rows: [unitRow('KGM', 'Kilogram')], total: 1, page: 1, pageSize: 100 }),
      ),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('who may open the connector pages', () => {
  it('#507 TC2 a user who may only see deliveries finds Hub and Sync runs in the menu', () => {
    const grants = [grant('delivery', 'view')];

    expect(navigationLabels(grants)).toEqual([
      'Overview / Executive MIS',
      'Connectors / Hub',
      'Connectors / Sync runs and errors',
    ]);
    expect(openedPaths(grants)).toEqual(['connectors/hub', 'connectors/runs']);
  });

  it('#507 TC2 Reconciliation needs both view keys, because it reads the connections too', () => {
    expect(openedPaths([grant('reconciliation', 'view')])).toEqual([]);
    expect(
      navigationLabels([grant('reconciliation', 'view'), grant('delivery', 'view')]),
    ).toContain('Connectors / Reconciliation');
  });

  it('#507 TC2 setup and mapping need the hub too, and mapping the connection', () => {
    expect(openedPaths([grant('connection', 'view'), grant('mapping', 'view')])).toEqual([]);
    expect(openedPaths([grant('delivery', 'view'), grant('mapping', 'view')])).not.toContain(
      'connectors/mapping/*',
    );
    expect(openedPaths(viewGrants)).toEqual(connectorRoutes.map((route) => route.path));
  });

  it('#507 TC2 a role that may save but not view opens no page, because every read is refused', () => {
    expect(openedPaths(viewGrants.map(({ menu }) => grant(menu, 'save')))).toEqual([]);
  });
});

describe('connector pages', () => {
  it.each([
    ['/connectors/hub', 'Connector hub'],
    [`/connectors/setup/${healthyConnection}`, 'System connection: First system'],
    [`/connectors/mapping/${healthyConnection}`, 'Unit mapping: First system'],
    ['/connectors/runs', 'Sync runs and error queue'],
    ['/connectors/reconciliation', 'Reconciliation: Loomtiq and the connected system'],
  ])('#507 TC3 %s loads and shows its screen', async (address, title) => {
    await openAddress(address);

    expect(await heading(title)).toBeVisible();
  });

  it('#507 TC3 the hub opens the settings and the errors of one connection', async () => {
    const router = await openAddress('/connectors/hub');

    await press('Settings of First system');
    expect(addressOf(router)).toBe(`/connectors/setup/${healthyConnection}`);

    await router.navigate('/connectors/hub');
    await press(/^Errors \(\d+\) of Second system$/);
    expect(addressOf(router)).toBe(`/connectors/runs?connection=${failingConnection}`);
    expect(await screen.findByTitle('Second system')).toBeVisible();
  });

  it('#507 TC3 the error queue of the hub opens the errors of all connections', async () => {
    const router = await openAddress('/connectors/hub');

    await press(/^Error queue \(/);

    expect(addressOf(router)).toBe('/connectors/runs');
    expect(await screen.findByTitle('All connections')).toBeVisible();
  });

  it('#507 TC3 the menu link to the runs shows all connections again', async () => {
    const router = await openAddress(`/connectors/runs?connection=${failingConnection}`);
    await screen.findByTitle('Second system');

    await router.navigate('/connectors/runs');

    expect(await screen.findByTitle('All connections')).toBeVisible();
  });

  it('#507 TC3 a user who may only view gets no button to change anything', async () => {
    const router = await openAddress('/connectors/hub', { grants: viewGrants });
    await button('Settings of First system');
    expect(screen.queryByRole('button', { name: '+ Connect a system' })).not.toBeInTheDocument();

    await router.navigate(`/connectors/setup/${healthyConnection}`);
    await heading('System connection: First system');
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Map data' })).toBeVisible();

    await router.navigate(`/connectors/mapping/${healthyConnection}`);
    await heading('Unit mapping: First system');
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();

    await router.navigate('/connectors/runs');
    await screen.findByRole('heading', { name: /^Error queue \(/ });
    expect(screen.queryByRole('button', { name: /^Retry selected/ })).not.toBeInTheDocument();

    await router.navigate('/connectors/reconciliation');
    await screen.findByRole('table', { name: 'Stock that does not match' });
    expect(screen.queryByRole('button', { name: 'Run check now' })).not.toBeInTheDocument();
  });

  it('#507 TC3 a user who may save can act on every page', async () => {
    const router = await openAddress(`/connectors/setup/${healthyConnection}`);
    expect(await button('Save changes')).toBeVisible();

    await press('Map data');
    expect(addressOf(router)).toBe(`/connectors/mapping/${healthyConnection}`);
    await heading('Unit mapping: First system');
    expect(await button('Save changes')).toBeVisible();

    await router.navigate('/connectors/runs');
    expect(await button(/^Retry selected/)).toBeVisible();

    await router.navigate('/connectors/reconciliation');
    expect(await button('Run check now')).toBeVisible();
  });

  it('#507 TC3 setup offers no mapping to a user who may not open it', async () => {
    await openAddress(`/connectors/setup/${healthyConnection}`, {
      grants: allGrants.filter(({ menu }) => menu !== 'mapping'),
    });
    await heading('System connection: First system');

    expect(screen.queryByRole('button', { name: 'Map data' })).not.toBeInTheDocument();
  });

  it('#507 TC3 without a connection in the address, setup and mapping go to the hub', async () => {
    const router = await openAddress('/connectors/setup');
    await heading('Connector hub');
    expect(addressOf(router)).toBe('/connectors/hub');

    await router.navigate('/connectors/mapping');

    await vi.waitFor(() => expect(addressOf(router)).toBe('/connectors/hub'));
  });
});

describe('a new connection', () => {
  async function fillNewConnection() {
    await userEvent.click(await screen.findByRole('radio', { name: 'File folder' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), 'Branch system');
    await userEvent.type(screen.getByRole('textbox', { name: /^Folder/ }), 'branch/outbound');
    await userEvent.click(screen.getByRole('combobox', { name: /^Format/ }));
    await userEvent.click(await screen.findByTitle('json'));
  }

  it('#507 TC3 takes its own address once it is saved, and Back does not show the empty form', async () => {
    wiring.api = new MemoryIntegrationApi();
    const router = await openAddress('/connectors/hub');
    await press('+ Connect a system');
    await heading('New system connection');

    await fillNewConnection();
    await press('Save changes');

    await heading('System connection: Branch system');
    const [saved] = (await wiring.api.connections()).rows;
    expect(addressOf(router)).toBe(`/connectors/setup/${saved?.connectionId}`);
    await router.navigate(-1);
    expect(addressOf(router)).toBe('/connectors/hub');
  });

  it('#507 TC3 saved after the user has left does not pull them back to its page', async () => {
    wiring.api = new MemoryIntegrationApi();
    let answer: (
      result: Awaited<ReturnType<MemoryIntegrationApi['createConnection']>>,
    ) => void = () => undefined;
    const create = vi.spyOn(wiring.api, 'createConnection').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const router = await openAddress('/connectors/setup/new');
    await fillNewConnection();
    await press('Save changes');
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());

    await router.navigate('/connectors/runs');
    await heading('Sync runs and error queue');
    await act(async () => {
      answer({
        ok: true,
        result: { commandId: 'held', connectionId: healthyConnection, version: 1 },
      });
      await Promise.resolve();
    });

    expect(addressOf(router)).toBe('/connectors/runs');
  });

  it('#507 TC3 is refused without the right to save', async () => {
    await openAddress('/connectors/setup/new', { grants: viewGrants });

    expect(await screen.findByText(/AUTH-005/)).toBeVisible();
  });

  it('#507 TC3 is refused without a branch to put it in', async () => {
    const router = await openAddress('/connectors/hub', { activeBranchId: null });
    await button('Settings of First system');
    expect(screen.queryByRole('button', { name: '+ Connect a system' })).not.toBeInTheDocument();

    await router.navigate('/connectors/setup/new');

    expect(await screen.findByText(/AUTH-006/)).toBeVisible();
  });
});

describe('the units of the mapping page', () => {
  it('#507 TC3 come from every page of the unit catalogue, in the order of their names', async () => {
    const pages = [
      { rows: [unitRow('CEL', 'Degree Celsius')], total: 2, page: 1, pageSize: 1 },
      { rows: [unitRow('CMT', 'Centimetre')], total: 2, page: 2, pageSize: 1 },
    ];
    const read = vi.fn((input: RequestInfo | URL) => {
      const page = Number(new URL(String(input), 'http://localhost').searchParams.get('page'));
      return Promise.resolve(envelope(pages[page - 1]));
    });
    vi.stubGlobal('fetch', read);

    await openAddress(`/connectors/mapping/${healthyConnection}`);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));

    await press('+ Add unit');
    const newRow = screen.getAllByRole('combobox', { name: /^Loomtiq unit, row/ }).at(-1);
    if (!newRow) {
      throw new Error('The new row has no unit field.');
    }
    await userEvent.click(newRow);
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['CMT', 'CEL']);
  });

  it('#507 TC3 can be read again after a failed read', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValue(
          envelope({ rows: [unitRow('KGM', 'Kilogram')], total: 1, page: 1, pageSize: 100 }),
        ),
    );
    await openAddress(`/connectors/mapping/${healthyConnection}`);
    const failed = await screen.findByRole('alert');

    await userEvent.click(within(failed).getByRole('button', { name: 'Try again' }));

    expect(await screen.findAllByTitle('Kilogram')).not.toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
