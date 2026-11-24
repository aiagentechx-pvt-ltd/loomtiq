import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider, type RouterProviderProps } from 'react-router';
import { LayoutProvider } from '@loomtiq/ui/shell';
import { webRoutes } from './modules/registry';
import { buildRoutes } from './modules/routes';
import { queryClient } from './session/query-client';
import { SessionProvider } from './session/session';
import { layoutFromPin } from './shell/nav-pin';

const browserRouter = createBrowserRouter(buildRoutes(webRoutes));

export function App({ router = browserRouter }: { router?: RouterProviderProps['router'] }) {
  // Read once: the provider applies it on its first render only.
  const [firstLayout] = useState(() => layoutFromPin());
  return (
    <QueryClientProvider client={queryClient}>
      <LayoutProvider initialLayout={firstLayout}>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </LayoutProvider>
    </QueryClientProvider>
  );
}
