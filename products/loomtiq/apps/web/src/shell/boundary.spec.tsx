import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { OutletBoundary } from './boundary';

function Broken(): never {
  throw new Error('render failed');
}

function Frame() {
  const { pathname } = useLocation();
  return (
    <OutletBoundary resetKey={pathname}>
      <Outlet />
    </OutletBoundary>
  );
}

const mounts = vi.fn();

function Employees() {
  useEffect(() => {
    mounts();
  }, []);
  return <p>Employees list</p>;
}

function show(start: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Frame />,
        children: [
          { path: 'broken', element: <Broken /> },
          { path: 'roles', element: <p>Roles screen</p> },
          { path: 'hr/employees/*', element: <Employees /> },
        ],
      },
    ],
    { initialEntries: [start] },
  );
  render(
    <UiKitProvider>
      <RouterProvider router={router} />
    </UiKitProvider>,
  );
  return router;
}

describe('OutletBoundary', () => {
  it('clears the error panel when the person moves to another screen', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const router = show('/broken');
    expect(screen.queryByText('Roles screen')).toBeNull();
    await act(async () => {
      await router.navigate('/roles');
    });
    expect(screen.getByText('Roles screen')).toBeTruthy();
    quiet.mockRestore();
  });

  it('does not remount a screen on a move within it', async () => {
    mounts.mockClear();
    const router = show('/hr/employees');
    expect(screen.getByText('Employees list')).toBeTruthy();
    await act(async () => {
      await router.navigate('/hr/employees/E-104');
    });
    expect(mounts).toHaveBeenCalledOnce();
  });
});
