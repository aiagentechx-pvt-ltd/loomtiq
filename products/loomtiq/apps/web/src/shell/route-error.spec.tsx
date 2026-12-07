import { fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { reloadSeam, UiKitProvider } from '@loomtiq/ui/shell';
import { RouteError } from './route-error';

function show(failure: Error, colorScheme: 'light' | 'dark' = 'light') {
  function Broken(): never {
    throw failure;
  }
  const router = createMemoryRouter(
    [{ path: '/', element: <Broken />, errorElement: <RouteError /> }],
    { initialEntries: ['/'] },
  );
  return render(
    <UiKitProvider colorScheme={colorScheme}>
      <RouterProvider router={router} />
    </UiKitProvider>,
  );
}

const missingFile = new Error('Failed to fetch dynamically imported module: /assets/page-1.js');

describe('RouteError', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('#126 TC3 names a missing file SHELL-002 and hides the router text', () => {
    show(missingFile);
    expect(screen.getByRole('heading', { name: 'Something went wrong.' })).toBeTruthy();
    expect(screen.getByText('Code SHELL-002')).toBeTruthy();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
    expect(screen.queryByText(/dynamically imported/)).toBeNull();
  });

  it('#126 TC4 names any other error SHELL-001', () => {
    show(new Error('render failed'));
    expect(screen.getByText('Code SHELL-001')).toBeTruthy();
    expect(screen.queryByText(/render failed/)).toBeNull();
  });

  it('#126 TC5 reloads the page when the person presses Reload', () => {
    const reload = vi.spyOn(reloadSeam, 'reload').mockImplementation(() => undefined);
    show(new Error('render failed'));
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(['light', 'dark'] as const)('#126 TC6 has no axe violations in %s', async (scheme) => {
    const { container } = show(missingFile, scheme);
    const result = await axe.run(container, { resultTypes: ['violations'] });
    expect(result.violations).toEqual([]);
  });
});
