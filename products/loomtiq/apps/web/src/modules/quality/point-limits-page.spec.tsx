import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import PointLimitsPage from './point-limits-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

// The screen has its own specs; the page only passes it the client and the right to change.
vi.mock('@loomtiq/fabric-inspection/ui', () => ({
  httpPointLimitsApi: () => ({}),
  PointLimitsScreen: ({ canEdit }: { canEdit: boolean }) => (
    <p>{canEdit ? 'limits to change' : 'limits to read'}</p>
  ),
}));

afterEach(cleanup);

function renderWith(actions: string[]) {
  session.grants = [{ module: 'quality', menu: 'standard-limit', actions }];
  render(
    <UiKitProvider timeZone="UTC">
      <PointLimitsPage />
    </UiKitProvider>,
  );
}

describe('point limits page', () => {
  it('#1222 TC17 lets the holder of the edit right change the limits', () => {
    renderWith(['view', 'edit']);
    expect(screen.getByText('limits to change')).toBeInTheDocument();
  });

  it('#1222 TC17 only shows the limits with the view right', () => {
    renderWith(['view']);
    expect(screen.getByText('limits to read')).toBeInTheDocument();
  });

  it('#1222 TC17 shows access denied without a right on the limits', () => {
    renderWith([]);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });
});
