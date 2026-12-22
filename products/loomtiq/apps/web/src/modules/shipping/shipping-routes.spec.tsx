import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { navigationLabels } from '../../test/nav-labels';
import { sessionGrants } from '../../test/session-grants';
import { webRoutes } from '../registry';
import GateOutPage from './gate-out-page';

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

const gateOutRight = { module: 'shipping', menu: 'gate-out', actions: ['save'] };
const dispatchViewRight = { module: 'shipping', menu: 'dispatch', actions: ['view'] };
const receiptRight = { module: 'inventory', menu: 'production', actions: ['save'] };

afterEach(() => {
  cleanup();
  sessionGrants.grants = [];
});

describe('shipping routes', () => {
  it('FGD-T15 TC1 each route names its permission, and the print route owns its frame under the board', () => {
    const route = (path: string) => webRoutes.find((item) => item.path === path);
    expect(route('inventory/finished-goods')?.permission).toBe('inventory.production.save');
    expect(route('shipping/dispatches')?.permission).toBe('shipping.dispatch.view');
    expect(route('shipping/gate-out')?.permission).toBe('shipping.gate-out.save');
    expect(route('shipping/gate-out')?.ownsFrame).toBe(true);
    const detail = route('shipping/dispatches/*');
    expect(detail?.permission).toBe('shipping.dispatch.view');
    expect(detail?.href).toBe('shipping/dispatches');
    expect(detail?.parent).toBe('shipping/dispatches');
    expect(detail?.createCrumbKey).toBe('shipping.form.title');
    expect(detail?.ownsFrame).toBe(true);
    expect(detail?.nav).toBeUndefined();
  });

  it('FGD-T15 TC4 the gate-out link shows only with the gate-out right, next to Gate entry', () => {
    expect(navigationLabels([gateOutRight])).toEqual(['Warehouse · GRN / Dispatch gate-out']);
    expect(navigationLabels([dispatchViewRight])).toEqual(['Inventory / Dispatches']);
    expect(navigationLabels([receiptRight])).toEqual(['Inventory / Finished goods']);
    expect(navigationLabels([dispatchViewRight, receiptRight])).not.toContain(
      'Warehouse · GRN / Dispatch gate-out',
    );
  });

  it('FGD-T15 TC4 the gate-out page refuses a user without the gate-out right', async () => {
    sessionGrants.grants = [dispatchViewRight];
    render(
      <UiKitProvider timeZone="UTC">
        <GateOutPage />
      </UiKitProvider>,
    );

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });
});
