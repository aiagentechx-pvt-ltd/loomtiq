# ADR-0020: The menu is the code catalogue, filtered by plan and role, arranged by settings

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Amends | [Technical plan](../technical-plan.md) D9 (authorisation) and D31 (settings) |
| Builds on | [ADR-0019](0019-plan-entitlements.md). Works with [ADR-0018](0018-navigation-layouts.md), which decides how the menu is drawn; this record decides what is in it |

## Context

A side menu must show only the modules, submenus and screens a user is granted, with access set at module, submenu, screen and action level, expand and collapse, and quick navigation to frequently used screens.

loomtiq runs as a service for many customers on several plans. The operator needs to see every product's modules in one place. Customers want to reorder, rename and hide menu items without a release. Access must be revocable at once.

There are two ways to keep the menu:

- **A: from the code.** Each module declares its screens and actions in code. The menu is built per user from that catalogue.
- **B: as database rows.** A tree of applications, modules, menus, submenus and permissions is edited by administrators at runtime. Each row names the route and the component it opens.

The repository already has A. Each module registers permission definitions with a module, screen, action, group (master, transaction, report or setup) and labels. The menu is built from the user's grants on every request, and the API guard checks the same keys.

## Decision

The menu has four layers. Each layer has one owner.

| Layer | What it holds | Owner | Where |
| --- | --- | --- | --- |
| 1. Catalogue | Which modules, groups, screens and actions exist | Developers | Code, released with the screen |
| 2. Plan | Which modules a customer bought | The platform operator | Database ([ADR-0019](0019-plan-entitlements.md)) |
| 3. Roles | What each person may do | The customer's administrator | Database (role matrix) |
| 4. Settings | Module and screen order, renamed labels, hidden screens, and each user's favourites and collapsed groups | The customer's administrator, then each user | Database (settings) |

The menu a user sees is the catalogue, limited to the modules in the plan and the screens on which the user holds at least one action, then arranged by the customer's settings and the user's own.

1. **The catalogue stays in code.** A screen and its menu entry ship together, so a menu entry can never point at a screen that doesn't exist. The menu and the API guard read the same keys, so a hidden screen is also a refused screen.
2. **The catalogue is published to a registry.** At deployment, each product writes its catalogue into a read-only registry table: product, version, modules, screens, actions, groups and labels. The operator's console reads every product's modules from it, and plans refer to its modules. Nobody edits the registry. A release replaces its rows.
3. **Settings arrange; they never grant.**
   - An administrator can reorder modules and screens, rename a label in the customer's language, and hide a screen for everyone.
   - A user can pin favourites and collapse groups.
   - A setting never shows a screen that the plan or the user's role doesn't allow.
   - Hiding is presentation only. A hidden screen stays reachable by a direct link for anyone whose role allows it. To take access away, change the role.
   - Settings follow D31: the nearest level wins, and the user over the customer.
   - Every administrator change is audited.
4. **Revocation is a role or plan change.** The menu and the guard read grants and the plan on every request, so a removed right disappears from the menu and is refused on the user's next request, with no sign-out.
5. **Internal keys never appear.** Keys marked `internal` are for system callers. They are left out of the menu, the role matrix and the registry's grantable list.

## Consequences

- **A new screen** is declared in the module's permissions file, released, published to the registry by the release, and offered to roles. There is no separate data migration.
- **Work still to do:** the registry table and its publish step, the "Menu settings" administration screen, favourites in the shell, and the plan filter in the menu endpoint and in the guard.
- **Layouts are separate.** Layouts decide how the menu is drawn and stay in the browser. Menu settings decide what the menu contains and its order, and are stored on the server for the whole customer.
- **No duplication.** No product keeps its own copy of a menu tree, and no menu row can drift from the code.

## Alternatives considered

- **B: menu rows edited at runtime.** Rejected.
  - Every new screen would need a code release and a data change in every environment, kept in step by hand.
  - A row could name a route or component that doesn't exist, and nothing would catch it before a user did.
  - The menu and the API guard could disagree, so a visible screen might be refused, or a hidden one reachable.
  - Everything an administrator needs to change at runtime (who sees what, order, labels, hiding, favourites) is already in layers 2 to 4.
- **Settings that can also grant.** Rejected. It would create a second, unaudited way to give access beside the role matrix.
