import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import StandardsPage from './standards-page';

type AssignmentLevel = NonNullable<MenuResponse['assignment']>['level'];

const session = vi.hoisted(() => ({
  menu: {},
}));

const limits = vi.hoisted(() => ({ standards: vi.fn() }));

vi.mock('../../session/session', () => ({ useSession: () => session }));

vi.mock('@loomtiq/quality/ui', async () => {
  const actual = await vi.importActual<typeof import('@loomtiq/quality/ui')>('@loomtiq/quality/ui');
  return {
    ...actual,
    httpInspectionApi: () => ({ setup: () => Promise.resolve(actual.standardsSample) }),
    httpStandardLimitsReads: () => {
      const reads = actual.memoryStandardLimitsReads([actual.standardLimitsSample]);
      limits.standards.mockImplementation(reads.standards);
      return { ...reads, standards: limits.standards };
    },
  };
});

afterEach(() => {
  cleanup();
  limits.standards.mockReset();
});

const inspectionView = { module: 'quality', menu: 'inspection', actions: ['view'] };

function renderPage(menus: MenuResponse['menus'], level: AssignmentLevel = 'corporate') {
  session.menu = { menus, assignment: { level } };
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/quality/standards']}>
        <Routes>
          <Route path="/quality/standards" element={<StandardsPage />} />
          <Route path="/quality/point-limits" element={<p>The limits page</p>} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('standards page', () => {
  it('#1823 TC1 opens for a person who may view inspections, without the limits they may not see', async () => {
    renderPage([inspectionView]);

    expect(await screen.findByRole('heading', { name: 'Standard A' })).toBeInTheDocument();
    expect(screen.queryByText('Limits in force')).not.toBeInTheDocument();
  });

  it('#1823 TC1 opens the limits page for a person who may change the limits', async () => {
    renderPage([
      inspectionView,
      { module: 'quality', menu: 'standard-limit', actions: ['view', 'edit'] },
    ]);

    await userEvent.click(await screen.findByRole('button', { name: 'Change the limits' }));

    expect(screen.getByText('The limits page')).toBeInTheDocument();
  });

  it('#1823 TC1 shows the limits without a way to change them to a person who may only view them', async () => {
    renderPage([inspectionView, { module: 'quality', menu: 'standard-limit', actions: ['view'] }]);

    expect(await screen.findByText('Limits in force')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change the limits' })).not.toBeInTheDocument();
  });

  it.each<AssignmentLevel>(['company', 'branch'])(
    '#1823 TC1 asks for no limits for a %s user, whom the server refuses them',
    async (level) => {
      const limitRights = { module: 'quality', menu: 'standard-limit', actions: ['view', 'edit'] };
      renderPage([inspectionView, limitRights], level);

      expect(await screen.findByRole('heading', { name: 'Standard A' })).toBeInTheDocument();
      expect(limits.standards).not.toHaveBeenCalled();
      expect(screen.queryByText('Limits in force')).not.toBeInTheDocument();
      expect(screen.queryByText('The limits could not be loaded.')).not.toBeInTheDocument();
    },
  );

  it('#1823 TC2 is denied without the right to view inspections', () => {
    renderPage([{ ...inspectionView, actions: ['save'] }]);

    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });
});
