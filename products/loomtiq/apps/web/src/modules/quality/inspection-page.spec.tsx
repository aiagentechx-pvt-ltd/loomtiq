import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import InspectionPage from './inspection-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const inspection = vi.hoisted(
  (): { run: () => Promise<{ standard: { scoringMethodKey?: string } } | null> } => ({
    run: () => Promise.resolve(null),
  }),
);

interface CaptureProps {
  requestId: string;
  canCapture: boolean;
  onFinished: () => void;
}

// The capture screens have their own specs; the page only passes one the request, the right and the exit.
vi.mock('@loomtiq/fabric-inspection/ui', () => ({
  FourPointCaptureScreen: ({ requestId, canCapture, onFinished }: CaptureProps) => (
    <button
      type="button"
      onClick={onFinished}
      disabled={!canCapture}
    >{`Capture ${requestId}`}</button>
  ),
}));

vi.mock('@loomtiq/quality/ui', () => ({
  httpInspectionApi: () => ({ run: () => inspection.run() }),
  CharacteristicCaptureScreen: ({ requestId }: CaptureProps) => (
    <p>{`Characteristics of ${requestId}`}</p>
  ),
}));

function inspectedBy(scoringMethodKey?: string) {
  inspection.run = () => Promise.resolve({ standard: { scoringMethodKey } });
}

beforeEach(() => {
  inspectedBy('four_point');
});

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

  it('#1419 TC1 opens the characteristic capture screen for characteristic_limits', async () => {
    session.grants = [saveRight];
    inspectedBy('characteristic_limits');
    renderPage();
    expect(await screen.findByText('Characteristics of request-1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Capture/ })).toBeNull();
  });

  it('#1419 TC2 opens the 4-point screen for four_point, and when an older api names no method', async () => {
    session.grants = [saveRight];
    for (const methodKey of ['four_point', undefined]) {
      inspectedBy(methodKey);
      renderPage();
      expect(await screen.findByRole('button', { name: 'Capture request-1' })).toBeEnabled();
      cleanup();
    }
  });

  it('#1419 TC3 names the method when no screen captures it', async () => {
    session.grants = [saveRight];
    inspectedBy('method_x');
    renderPage();
    expect(await screen.findByText(/method_x/)).toBeInTheDocument();
  });

  it('#1419 says so when the request has no inspection', async () => {
    session.grants = [saveRight];
    inspection.run = () => Promise.resolve(null);
    renderPage();
    expect(await screen.findByText('This request has no inspection yet.')).toBeInTheDocument();
  });

  it('#1419 offers a retry when the read fails', async () => {
    session.grants = [saveRight];
    inspection.run = () => Promise.reject(new Error('offline'));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    inspectedBy('four_point');
    await userEvent.setup().click(retry);
    expect(await screen.findByRole('button', { name: 'Capture request-1' })).toBeEnabled();
  });
});
