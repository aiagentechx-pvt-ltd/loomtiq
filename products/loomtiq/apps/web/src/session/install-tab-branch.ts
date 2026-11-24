import { withApiVersion } from './api-version';
import { withTabBranch } from './tab-branch';

// Imported first by `main.tsx`, so every client the app builds afterwards sends the tab's branch
// and reaches the api under its version.
globalThis.fetch = withApiVersion(withTabBranch(globalThis.fetch.bind(globalThis)));
