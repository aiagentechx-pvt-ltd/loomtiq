import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import PolicyPage from './policy-page';

vi.mock('../../session/session', () => ({
  useSession: () => ({
    setDirty: () => undefined,
    menu: { menus: [{ module: 'access', menu: 'policy', actions: ['view', 'edit'] }] },
  }),
}));

function answer(url: string): Response {
  if (url.startsWith('/access/applications')) {
    return Response.json({ ['data']: [{ id: 'web', name: 'Web' }] });
  }
  return Response.json({
    ['data']: {
      application: null,
      version: 1,
      values: { 'password.minLength': { value: 10, source: 'customer' } },
    },
  });
}

describe('Security settings page', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('#656 TC9 draws one title, the subtitle once and the shield tile in its own frame', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => answer(url)),
    );
    const router = createMemoryRouter([{ path: '/', element: <PolicyPage /> }]);
    const { container } = render(
      <UiKitProvider>
        <RouterProvider router={router} />
      </UiKitProvider>,
    );
    await screen.findByRole('group', { name: 'Minimum length' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })[0]?.textContent).toBe('Security settings');
    expect(screen.getAllByText('Rules for passwords, sessions and wrong passwords.')).toHaveLength(
      1,
    );
    expect(container.querySelectorAll('.lq-page-tile')).toHaveLength(1);
  });
});
