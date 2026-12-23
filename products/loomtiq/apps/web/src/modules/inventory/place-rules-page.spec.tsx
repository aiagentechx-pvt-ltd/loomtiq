import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryPlaceRuleApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { navigationLabels } from '../../test/nav-labels';
import { sessionGrants } from '../../test/session-grants';
import PlaceRulesPage from './place-rules-page';
import PutAwayPage from './put-away-page';

const memoryRules = vi.hoisted(() => ({ current: undefined as unknown }));
const putAwayProps = vi.hoisted(() => ({ seen: [] as Record<string, unknown>[] }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/inventory/ui')>();
  return {
    ...actual,
    httpPlaceRuleApi: () => memoryRules.current,
    httpInventoryReadApi: () => new actual.MemoryInventoryReadApi(),
    PutAwayScreen: (props: Parameters<typeof actual.PutAwayScreen>[0]) => {
      putAwayProps.seen.push({ ...props });
      return actual.PutAwayScreen(props);
    },
  };
});

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

const viewRight = { module: 'inventory', menu: 'place-rule', actions: ['view'] };
const saveRight = { module: 'inventory', menu: 'place-rule', actions: ['view', 'save'] };
const stockViewRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const putAwayRight = { module: 'inventory', menu: 'put-away', actions: ['save'] };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionGrants.grants = [];
  putAwayProps.seen = [];
});

function renderRulesPage(api: MemoryPlaceRuleApi = new MemoryPlaceRuleApi()) {
  memoryRules.current = api;
  render(
    <UiKitProvider timeZone="UTC">
      <PlaceRulesPage />
    </UiKitProvider>,
  );
}

describe('place rules page', () => {
  it('#936 TC1 a user with place-rule save sees the setup page in the menu and saves a rule', async () => {
    sessionGrants.grants = [saveRight];
    expect(navigationLabels([saveRight])).toEqual(['Inventory / Zones and capacity']);
    renderRulesPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Edit STO-A3' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await screen.findByTitle('Zone A'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const table = await screen.findByRole('table', { name: 'Place rules' });
    const savedRow = within(table)
      .getAllByRole('row')
      .find((row) => row.textContent?.includes('STO-A3'));
    expect(savedRow).toHaveTextContent('Zone A');
  });

  it('#936 TC1 a user with only the view right sees the rules and no Edit buttons', async () => {
    sessionGrants.grants = [viewRight];
    renderRulesPage();

    expect(await screen.findByRole('table', { name: 'Place rules' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('#936 TC1 a failed zone read says so and offers to try again', async () => {
    sessionGrants.grants = [saveRight];
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'zones').mockRejectedValueOnce(new Error('offline'));
    renderRulesPage(api);

    expect(await screen.findByText('The zones could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }));
    expect(await screen.findByRole('table', { name: 'Place rules' })).toBeInTheDocument();
  });

  it('#933 TC11 the place picker shows to a person who may also read the places', async () => {
    const readPlaces = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(Response.json({ ['data']: { rows: [], nextPageToken: null } })),
      );
    sessionGrants.grants = [saveRight, stockViewRight];
    renderRulesPage();
    expect(
      await screen.findByRole('combobox', { name: 'Set the zone of a place' }),
    ).toBeInTheDocument();
    expect(String(readPlaces.mock.calls[0]?.[0])).toContain('/v1/inventory/locations');
  });

  it('#933 TC11 there is no place picker without the right to read the places', async () => {
    sessionGrants.grants = [saveRight];
    renderRulesPage();
    await screen.findByRole('table', { name: 'Place rules' });
    expect(screen.queryByRole('combobox', { name: 'Set the zone of a place' })).toBeNull();
  });

  it('#936 TC2 a user with only put-away save gets the suggestion read and no setup entry', async () => {
    sessionGrants.grants = [putAwayRight];
    memoryRules.current = new MemoryPlaceRuleApi();
    render(
      <UiKitProvider timeZone="UTC">
        <PutAwayPage />
      </UiKitProvider>,
    );

    await waitFor(() => {
      expect(putAwayProps.seen[0]).toMatchObject({ placeRules: memoryRules.current });
    });
    expect(navigationLabels([putAwayRight])).toEqual(['Warehouse · GRN / Putaway']);
  });

  it('#936 TC2 a user without the place-rule view right is refused with AUTH-005', async () => {
    sessionGrants.grants = [putAwayRight];
    renderRulesPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });
});
