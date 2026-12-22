import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import InspectionPage from './inspection-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

// The capture screen has its own specs; the page only passes it the request, the right and the exit.
vi.mock('@loomtiq/fabric-inspection/ui', () => ({
  FourPointCaptureScreen: (props: {
    requestId: string;
    canCapture: boolean;
    onFinished: () => void;
  }) => (
    <button
      type="button"
      onClick={props.onFinished}
      disabled={!props.canCapture}
    >{`Capture ${props.requestId}`}</button>
  ),
}));

afterEach(() => {
  cleanup();
  session.grants = [];
});

const saveRight = { module: 'quality', menu: 'inspection', actions: ['save'] };

function renderPage() {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/quality/inspections/request-1']}>
        <Routes>
          <Route path="/quality/inspections/*" element={<InspectionPage />} />
          <Route path="/quality/worklist" element={<p>worklist-opened</p>} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('inspection page', () => {
  it('#964 TC1 opens the capture screen for the request with the inspection right', async () => {
    session.grants = [saveRight];
    renderPage();
    expect(await screen.findByRole('button', { name: 'Capture request-1' })).toBeEnabled();
  });

  it('#964 TC1 shows access denied without the inspection right', () => {
    session.grants = [{ module: 'quality', menu: 'request', actions: ['view'] }];
    renderPage();
    expect(screen.queryByRole('button', { name: /^Capture/ })).toBeNull();
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#964 TC1 returns to the worklist when the lot is finished', async () => {
    session.grants = [saveRight];
    renderPage();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Capture request-1' }));
    expect(await screen.findByText('worklist-opened')).toBeInTheDocument();
  });
});
