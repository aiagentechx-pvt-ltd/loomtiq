import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import StandardsPage from './standards-page';

const granted = vi.hoisted(
  (): { menus: { module: string; menu: string; actions: string[] }[] } => ({
    menus: [],
  }),
);

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: granted.menus } }),
}));

vi.mock('@loomtiq/quality/ui', async () => {
  const actual = await vi.importActual<typeof import('@loomtiq/quality/ui')>('@loomtiq/quality/ui');
  return {
    ...actual,
    httpInspectionApi: () => new actual.MemoryInspectionApi(),
  };
});

afterEach(cleanup);

function renderWith(menus: { module: string; menu: string; actions: string[] }[]) {
  granted.menus = menus;
  render(
    <UiKitProvider timeZone="UTC">
      <StandardsPage />
    </UiKitProvider>,
  );
}

describe('standards page', () => {
  it('#1823 TC1 opens with the permission', async () => {
    renderWith([{ module: 'quality', menu: 'inspection', actions: ['view'] }]);
    expect(await screen.findByRole('heading', { name: 'Standards' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standard A' })).toBeInTheDocument();
  });

  it('#1823 TC2 needs the permission', () => {
    renderWith([]);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#1823 TC3 matches INS-Standards: the standards of the pack show', async () => {
    renderWith([
      { module: 'quality', menu: 'inspection', actions: ['view'] },
      { module: 'quality', menu: 'standard-limit', actions: ['view'] },
    ]);
    expect(await screen.findByRole('heading', { name: 'Standards' })).toBeInTheDocument();
    expect(
      screen.getByText('What each standard tests, and what counts as a pass.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standard B' })).toBeInTheDocument();
  });
});
