// First, so every client built below sends the tab's branch.
import './session/install-tab-branch';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installPreloadErrorReload } from '@loomtiq/ui/shell';
import { App } from './App';
import { bindPageCache } from './session/history';
import { queryClient } from './session/query-client';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root was not found');
}
const appRoot = rootElement;

let reactRoot: Root | null = null;

function mount(): void {
  reactRoot?.unmount();
  reactRoot = createRoot(appRoot);
  reactRoot.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

installPreloadErrorReload();
bindPageCache(appRoot, {
  clear: () => {
    queryClient.clear();
    reactRoot?.unmount();
    reactRoot = null;
  },
  mount,
});
mount();
