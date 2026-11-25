# T04: The branch step after sign-in, restyled to the design (AUTH-03)

| Field | Value |
| --- | --- |
| Area | `platform/ui/src/shell/choose-branch-page.tsx` (and small new files beside it if it grows), `branch-step-frame.tsx` if the top bar needs it, `shell.css`, the `shell.chooseBranch.*` keys in `platform/ui/src/i18n/en.ts`, `choose-branch-page.spec.tsx`, `platform/ui/src/stories/ChooseBranchPage.stories.tsx`; the wiring in `products/loomtiq/apps/web/src/modules/routes.tsx` (the `choose-branch` block only) and, if needed, a new small file in `products/loomtiq/apps/web/src/session/` |
| Goal | The page a person sees after sign-in when they may work in several branches and have no default looks like the design's "choose plant" screen (AUTH-03), keeps today's behaviour, and lets them make their choice the default |
| Contract | None new. Uses what exists: the chooser's branches (`session.chooser`), `setDefaultBranch` in `products/loomtiq/apps/web/src/session/profile.ts` (`PATCH /auth/default-branch`) |
| Generator | None |
| Copy this | The page itself (keep its props, states and keyboard behaviour). For the card grid and container breakpoints, T01's sign-in page (`platform/iam/src/sign-in-page.ts`, `container-type: inline-size`). For a failed `setDefaultBranch`, how `products/loomtiq/apps/web/src/shell/profile-page.tsx` reports it |
| Depends on | Nothing. T03 (the design's colours and font) can land before or after: use theme tokens only, never colour values |
| Size | Medium. About 300 changed lines including tests |

The owner asked for this on 25 Nov 2026: the design's look for the steps after sign-in, **without two-step sign-in** (D10 stands). The design (AUTH-03, desktop 1440 and tablet) is described in this file. Where this file and the design differ, this file wins.

## What the design shows, and what this task does with it

| Design element | Decision | Why |
| --- | --- | --- |
| Top bar: product mark and name, the person's initials and name, Sign out | **Build** | The product name comes from the shell's existing branding, never from text in code |
| The client group's name in the top bar | **Drop** | Needs tenant configuration; the client's name never goes in code |
| Step dots "Step 3 of 3" | **Drop** | There is no two-step sign-in, so there are no steps to count |
| Greeting with the person's first name, and a lead line | **Build** | Use "Welcome, {name}". Not "Good morning": no branch is chosen yet, so there is no branch time to read (rule 4) |
| One card per branch in a responsive grid (`auto-fit`, minimum about 300 px): name large, code and division below, "Open {name} →" | **Build** | Replaces the radio list and the Open button. A card is a real `<button>`: one click or Enter opens that branch |
| The person's roles in each branch | **Drop for now** | The chooser doesn't carry roles. List it in the pull request notes |
| ERP tag; sync errors, vehicles at the gate, GRNs today | **Drop** | Need the connector and receipt modules |
| "All units" group card | **Drop** | No group view exists |
| "Always open {branch} after I sign in" checkbox | **Build** as "Always open the branch I choose after I sign in" | See below |
| "Needs you" and "Pick up where you left off" | **Drop** | Need the task and connector modules |
| "Last sign-in … Not you? Review your sessions" | **Build only if** the last sign-in time is already in the session at this step, with no new request. Otherwise leave it out and say so in the report | — |
| Search, "branch no longer available", "did not open", the opening state | **Keep** as they are today | Today's behaviour |

The words stay "branch" (the domain's term). The design's word "plant" can come later as a pack label.

### The default checkbox

- It is off by default, and there is no checkbox when only one branch is listed.
- `onOpen` reports whether it was ticked (for example `onOpen(branchId, { makeDefault })`). The page sends nothing itself, as today.
- The web wiring, when it is ticked, saves the default with the existing `setDefaultBranch`, then opens the branch. If saving fails, the branch still opens, and the failure is shown the way the profile page shows it. Never swallow it (R17).
- Don't add the new wiring to `session/session.tsx` (1,087 lines, baselined): put it in `routes.tsx`'s choose-branch block or in a new small file in `session/`.

### Look

- Theme tokens only (no hex values); T03 brings the design's colours and font. Radii and spacing from the design where a token exists.
- Tablet: one container breakpoint at 900 px, as in the design (smaller paddings, the person's name hidden beside the initials).
- Never override `.ant-*` styles (rule 9). Check the installed antd API (`pnpm antd` or `node_modules/antd/es/<component>/index.d.ts`) before using a component.

## Acceptance criteria and checks

Name each test after its case (`T04 TC1`).

- **AC1** Choosing is one action.
  - **TC1** (unit, `choose-branch-page.spec.tsx`) Each branch is a button named "Open {name}"; clicking one calls `onOpen` with its id and `makeDefault: false`; while `opening` is set, every card is disabled and the opening one says so.
- **AC2** The default can be set here.
  - **TC2** (unit) Ticking the checkbox and opening a branch calls `onOpen` with `makeDefault: true`. With one branch there is no checkbox.
  - **TC3** (web) When `makeDefault` is true the wiring calls `setDefaultBranch` with the branch id before opening it; when saving fails the branch still opens and the failure is shown.
- **AC3** Nothing was lost.
  - **TC4** (unit) The existing tests for search (at `searchFrom` branches), no match, lost and failed still pass, changed only where the radio list became cards.
- **AC4** Accessible.
  - **TC5** (unit) axe finds no violations, light and dark (follow how the existing `platform/ui` specs run axe, if they do; otherwise how `platform/iam/src/sign-in-page.a11y.spec.ts` does).
- **AC5** No client or industry text.
  - **TC6** The task's added lines name no plant, industry or ERP: `git diff origin/main...HEAD -- platform/ui products/loomtiq/apps/web | grep '^+' | grep -i -w -E "plant|apparel|erp"` prints nothing.
- **AC6** Checks pass, run light (other agents may be running tests on this machine):
  - `ui` lint and typecheck; the two spec files only (`vitest run src/shell/choose-branch-page.spec.tsx src/stories/catalogue.spec.ts` in `platform/ui`), plus the web spec that covers TC3, alone;
  - `loomtiq-web` typecheck;
  - `node tools/readability/check-baselines.mjs`: no baseline grows. (The planner runs `pnpm readability:knip-jscpd` at merge: it scans the whole repository.)

## Out of scope

Two-step sign-in (AUTH-02). The floor device badge sign-in (AUTH-04): the floor app doesn't exist yet, and badge and PIN sign-in need [ADR-0023](../../decisions/0023-shared-device-sign-in.md) ([floor plan](../floor/README.md)). The top bar's branch switcher (T02). Roles per branch, the client group's name, the signal numbers, the group card, "Needs you" and "Pick up where you left off".
