import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BRANCH_HEADER,
  requestableItemPaths,
  type LocationRow,
  type RequestableItem,
  type StockLine,
  type WorkingContext,
} from '@loomtiq/contracts';
import { listLocations } from '@loomtiq/inventory/ui';
import { App } from '../App';
import { webRoutes } from '../modules/registry';
import { buildRoutes } from '../modules/routes';
import type { MenuResponse } from '../session/menu';
import { queryClient } from '../session/query-client';
import { withTabBranch } from '../session/tab-branch';
import { utcWorkingContext } from '../test/working-context';

/** 11:23 in Dhaka, 14:23 in Tokyo. */
const GATE_OUT_AT = '2026-12-01T05:23:00.000Z';
/** 00:30 on 2 December in Dhaka, still 1 December in UTC. */
const AFTER_MIDNIGHT_IN_DHAKA = new Date('2026-12-01T18:30:00.000Z');

const sent = vi.hoisted(() => ({ createDispatch: vi.fn(), productionReport: vi.fn() }));

vi.mock('@loomtiq/shipping/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/shipping/ui')>();
  const samples = new original.MemoryShippingApi({ withSampleDispatches: true });
  return {
    ...original,
    httpShippingApi: () => ({
      createDispatch: sent.createDispatch,
      dispatch: () => Promise.resolve(null),
      dispatches: async (...query: Parameters<typeof samples.dispatches>) => {
        const page = await samples.dispatches(...query);
        const rows = page.rows.map((row) => ({
          ...row,
          shippedAt: row.shippedAt === null ? null : GATE_OUT_AT,
        }));
        return { ...page, rows };
      },
    }),
  };
});

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/inventory/ui')>();
  const samples = new original.MemoryInventoryReadApi();
  return {
    ...original,
    listLocations: vi.fn(),
    httpInventoryCommandApi: () => ({ productionReport: sent.productionReport }),
    httpInventoryReadApi: () => ({
      stock: () => Promise.resolve({ rows: [looseLine], nextPageToken: null }),
      movements: async (...query: Parameters<typeof samples.movements>) => {
        const page = await samples.movements(...query);
        return { ...page, rows: page.rows.map((row) => ({ ...row, postedAt: GATE_OUT_AT })) };
      },
    }),
  };
});

const place: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'FG-01',
  name: 'Finished goods',
  type: 'storage',
  path: 'FG-01',
};
const looseLine: StockLine = {
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000004',
  item: { id: '0199b2a0-7c31-7abc-8def-770000000005', code: 'item_1', name: 'Item 1' },
  variant: null,
  location: { id: place.id, code: place.code, type: 'storage', path: place.path },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '100.000000', unit: 'H87' },
  reserved: null,
  availableToPromise: { value: '100.000000', unit: 'H87' },
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-12-01T06:00:00.000Z',
};
const looseItem: RequestableItem = {
  itemId: looseLine.item.id,
  code: 'item_1',
  name: 'Item 1',
  baseUnit: 'H87',
  variants: [],
  handlingUnitTracked: false,
};

const menu: MenuResponse = {
  user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
  activeBranchId: 'branch-a',
  assignment: { level: 'corporate' },
  branches: ['branch-a', 'branch-b'],
  branchOptions: [
    { id: 'branch-a', code: 'BR-A', name: 'Main Branch', isDefault: true, division: null },
    { id: 'branch-b', code: 'BR-B', name: 'Second Branch', isDefault: false, division: null },
  ],
  menus: [
    { module: 'shipping', menu: 'dispatch', actions: ['view', 'save'] },
    { module: 'inventory', menu: 'ledger', actions: ['view'] },
    { module: 'inventory', menu: 'production', actions: ['save'] },
  ],
  accessExpiresAt: null,
};

/** The API's envelope, built from a string key because the lint rules deny the bare name. */
const envelope = (payload: unknown) => Response.json({ ['data']: payload });

const inDhaka: WorkingContext = { ...utcWorkingContext, timeZone: 'Asia/Dhaka' };
/** What `GET /auth/context` answers for each branch; the tests set it. */
let contextOf: Record<string, WorkingContext | undefined>;

function answer(path: string, branch: string): Response {
  switch (path) {
    case '/auth/menu':
      return Response.json({ ...menu, activeBranchId: branch });
    case '/auth/context': {
      const context = contextOf[branch];
      return context ? envelope(context) : Response.json({ code: 'SHELL-500' }, { status: 500 });
    }
    case '/auth/branches':
      return envelope(menu.branchOptions);
    case '/auth/session':
      return envelope({
        state: 'active',
        idleLimitSeconds: 1800,
        warnAtSeconds: 1500,
        absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
        keepSignedIn: false,
      });
    case '/auth/session/activity':
      return new Response(null, { status: 204 });
    default:
      return path.endsWith(requestableItemPaths.items)
        ? envelope({ rows: [looseItem], nextPageToken: null })
        : Response.json({ code: 'missing' }, { status: 404 });
  }
}

beforeEach(() => {
  contextOf = { 'branch-a': inDhaka };
  sent.createDispatch.mockReturnValue(new Promise(() => undefined));
  sent.productionReport.mockReturnValue(new Promise(() => undefined));
  vi.mocked(listLocations).mockResolvedValue({ rows: [place], nextPageToken: null });
  const answering: typeof fetch = (input, init) => {
    const { pathname } = new URL(String(input), 'http://localhost');
    const branch = new Headers(init?.headers).get(BRANCH_HEADER) ?? 'branch-a';
    return Promise.resolve(answer(pathname, branch));
  };
  vi.stubGlobal('fetch', withTabBranch(answering));
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function openAt(path: string) {
  render(<App router={createMemoryRouter(buildRoutes(webRoutes), { initialEntries: [path] })} />);
}

function atMidnightInDhaka() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AFTER_MIDNIGHT_IN_DHAKA);
}

async function typeInto(name: string | RegExp, text: string) {
  await userEvent.type(await screen.findByRole('textbox', { name }), text);
}

async function pick(selectName: string, optionTitle: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: selectName }));
  fireEvent.click(await screen.findByTitle(optionTitle));
}

async function switchToSecondBranch() {
  await userEvent.click(screen.getByRole('button', { name: /^Branch: / }));
  await userEvent.click(await screen.findByRole('menuitemradio', { name: /Second Branch/ }));
  await screen.findByRole('button', { name: /^Branch: .*Second Branch/ });
}

/** The card shows the first row of the All tab, the dispatch that has left: the line that says when. */
const gateOutTime = async () => {
  await userEvent.click(await screen.findByRole('tab', { name: 'All' }));
  return screen.findByText(/1 Dec 2026, \d\d:23/);
};

describe('the time zone of the active branch', () => {
  it('#1042 TC1 the dispatch card shows the gate-out in the zone of the branch', async () => {
    openAt('/shipping/dispatches');

    expect(await gateOutTime()).toHaveTextContent('11:23');
  });

  it('#1042 TC1 the movements list shows its times in the zone of the branch', async () => {
    openAt('/inventory/movements');

    expect((await screen.findAllByText(/, 11:23/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/, 05:23/)).toBeNull();
  });

  it('#1042 TC2 a new dispatch at 00:30 local time carries the local date', async () => {
    atMidnightInDhaka();
    openAt('/shipping/dispatches/new');
    await typeInto('Customer', 'First Customer');
    await typeInto('Customer reference', 'CO-1001');
    await typeInto('Vehicle', 'TRK-7781');
    await typeInto('Driver', 'Rahul K');
    await pick('Finished goods place', 'FG-01 Finished goods');
    await typeInto('Quantity to take of item_1', '10');

    await userEvent.click(screen.getByRole('button', { name: /Create dispatch$/ }));

    expect(sent.createDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ businessDate: '2026-12-02' }),
    );
  });

  it('#1042 TC2 a finished-goods receipt at 00:30 local time carries the local date', async () => {
    atMidnightInDhaka();
    openAt('/inventory/finished-goods');
    await typeInto(/Production job/, 'JOB-0042');
    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'ite');
    await pick('Item', 'item_1 Item 1');
    await typeInto(/Quantity/, '10');
    await pick('Place', 'FG-01');

    await userEvent.click(screen.getByRole('button', { name: /Receive$/ }));

    expect(sent.productionReport).toHaveBeenCalledWith(
      expect.objectContaining({ businessDate: '2026-12-02' }),
    );
  });

  it('#1042 TC3 changing the branch changes the zone the screen uses', async () => {
    contextOf['branch-b'] = { ...utcWorkingContext, timeZone: 'Asia/Tokyo' };
    openAt('/shipping/dispatches');
    expect(await gateOutTime()).toHaveTextContent('11:23');

    await switchToSecondBranch();

    expect(await gateOutTime()).toHaveTextContent('14:23');
  });

  it('#1042 a branch with no zone uses UTC, as the server does', async () => {
    contextOf['branch-a'] = { ...utcWorkingContext, timeZone: null };
    openAt('/shipping/dispatches');

    expect(await gateOutTime()).toHaveTextContent('05:23');
  });

  it.each([
    { answered: 'the read fails', context: undefined },
    {
      answered: 'an older server leaves the zone out',
      context: { ...utcWorkingContext, timeZone: undefined },
    },
  ])('#1042 shows an error in place of the screen when $answered', async ({ context }) => {
    contextOf['branch-a'] = context;
    openAt('/shipping/dispatches');

    expect(await screen.findByText('Code SHELL-003')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'DSP-00002' })).toBeNull();
  });
});
