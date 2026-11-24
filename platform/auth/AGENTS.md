# platform/auth

OIDC client and permission checks for every product. No Better Auth client, no product roles, and no imports from `products/`.

Verified auth context, the scope resolver, the session wrapper, and row-level security policies come from `@loomtiq/tenancy`. Do not copy them. Product modules own the grant tables and register permissions through their `index.ts`. JWKS is injected: production uses the remote `{issuer}/jwks` set, and tests pass a local set. Verification allows EdDSA only.

A permission key is `module.menu.action`, where `menu` is the screen. The only actions are `save`, `view`, `edit`, `cancel`, `approve`, `print` and `export`; the catalogue rejects any other. A screen has an optional `group` (`master`, `transaction`, `report` or `setup`, default `setup`) that places it under Module > group > screen, and optional `menuLabel` and `moduleLabel` for the role matrix. A `report` screen allows only `view`, `print` and `export`. Every action of one screen carries the same group. A status change or a move is `edit`, not a separate action. `menus()` returns a screen when the user holds any action on it. A key marked `internal` is for system callers: it stays checkable, but `menus()` and `grantable()` leave it out, so no role or menu carries it. Products list and grant from `grantable()`, never from `list()`.
