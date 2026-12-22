import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LabellingApi } from '@loomtiq/labelling/ui';
import {
  MemoryPurchasingApi,
  receivingSampleIds,
  receivingSamplePeople,
  samplePackageLabels,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { makeApi } from '../labelling/labelling-fixtures';
import PackageLabelsPage from './package-labels-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);
const fakes = vi.hoisted((): { purchasing: unknown; labelling: unknown } => ({
  purchasing: null,
  labelling: null,
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => fakes.purchasing,
}));

vi.mock('@loomtiq/labelling/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/labelling/ui')>()),
  httpLabellingApi: () => fakes.labelling,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

afterEach(() => {
  cleanup();
  session.grants = [];
});

const viewRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };
const printRight = { module: 'labelling', menu: 'print', actions: ['save'] };

function openLabelsPage(labelling: LabellingApi) {
  fakes.purchasing = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  fakes.labelling = labelling;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[`/purchasing/labels/${receivingSampleIds.expectedReceipt}`]}>
        <Routes>
          <Route path="/purchasing/labels/*" element={<PackageLabelsPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
  return screen.findByRole('article', { name: 'PKG-0001' }, { timeout: 15_000 });
}

async function printOnce(api: LabellingApi, callNumber: number) {
  fireEvent.click(screen.getByRole('button', { name: 'Print on Zebra: Unit label' }));
  const dialog = await screen.findByRole('dialog');
  const confirm = await within(dialog).findByRole('button', { name: 'Print' });
  await waitFor(() => {
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });
  fireEvent.click(confirm);
  await waitFor(() => {
    expect(api.print).toHaveBeenCalledTimes(callNumber);
  });
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
}

describe('#924 package labels page printing', () => {
  it('#924 TC1 posts the print command for the receipt packages, with a fresh commandId for each print', async () => {
    session.grants = [viewRight, printRight];
    const api = makeApi();
    await openLabelsPage(api);
    const packageIds = samplePackageLabels().labels.map((label) => label.id);
    expect(screen.getByRole('button', { name: 'Print on Zebra: Unit label' })).toBeInTheDocument();
    expect(screen.getByText('Print on Zebra')).toBeInTheDocument();

    await printOnce(api, 1);
    await printOnce(api, 2);

    const [first, second] = vi.mocked(api.print).mock.calls.map(([command]) => command);
    expect(first?.kind).toBe('unit_face');
    expect(first?.subjects).toEqual(packageIds.map((id) => ({ kind: 'declared_package', id })));
    expect(first?.commandId).toMatch(/\S/);
    expect(second?.commandId).not.toBe(first?.commandId);
  });

  it('#924 TC2 shows no Zebra action to a person without labelling.print.save, and keeps the browser print', async () => {
    session.grants = [viewRight];
    await openLabelsPage(makeApi());
    expect(screen.queryByText('Print on Zebra')).toBeNull();
    expect(screen.queryByText('Reprint on Zebra')).toBeNull();
    expect(screen.getByRole('button', { name: 'Print labels' })).toBeInTheDocument();
  });
});
