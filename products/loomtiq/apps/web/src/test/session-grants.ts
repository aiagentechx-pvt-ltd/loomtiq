import type { MenuResponse } from '../session/menu';

/** The grants a page spec sets before it renders; the mocked session reads them. */
export const sessionGrants: { grants: { module: string; menu: string; actions: string[] }[] } = {
  grants: [],
};

/** Replacement for the `session` module: `vi.mock('../../session/session', () => import(...))`. */
export const sessionModule = {
  useSession: () => ({
    menu: { menus: sessionGrants.grants } satisfies Pick<MenuResponse, 'menus'>,
  }),
};
