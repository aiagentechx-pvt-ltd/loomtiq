# ui

Read technical plan D21 before changing theme code. Read `DESIGN.md` before building or reviewing a screen.

- Raw colour, type and motion values live in `@loomtiq/tokens`; `src/theme/palette.ts`, `palette-fills.ts` and `motion.ts` re-export them.
- Values antd has no token for are `--lq-*` variables in `src/theme/extra.ts`; antd mapping is in `src/theme/themes.ts`.
- Themes come from `buildTheme(scheme, density)`.
- Do not hard-code the derived 1–10 palette steps.
- The shell layout is one object (`src/shell/layout/config.ts`). Read and change the saved layout with `useLayout()`; the Layout and colours screen edits a draft through `useLayoutDraft()`. Do not mount a second `UiKitProvider` at the app root: `LayoutProvider` already does. Add a preset as data in `layoutPresets`, not as code.
- When antd is bumped in the root `package.json`, the CLI follows on its own: `tools/antd/run.mjs` reads the version from there. Update the version in the root `AGENTS.md` Ant Design paragraph and in `.claude/skills/antd/SKILL.md`.

The kit follows the design. When a screen mockup in `design/screens` that is planned for building shows a component this library lacks, add the component here, in its own task and pull request, merged before the screen that needs it: a story for each state, tokens and `--lq-*` variables only, its text in `platform/i18n/src/en.ts`, and a paragraph in `DESIGN.md`. A control, or a pattern in two or more mockups, belongs here, with narrow props, no business words and no import from `core` or a product. An arrangement only one screen uses stays in that screen's module, built from kit parts. When a mockup needs something the rules forbid (a contrast pair that fails, AG Grid Enterprise), stop and raise it on the issue for the CTO office. Do not add a component no mockup draws.

The login shell imports `@loomtiq/ui/shell`. That entry must not import the grid. `@loomtiq/ui/layout-screen` is loaded from a lazy route only, and the shell entry must not re-export it (`entry-chunk.spec.ts` enforces this). Screens that need AG Grid import `@loomtiq/ui/grid` from a lazy route. The list page is exported from that grid entry and must not load with the shell. Forms and the save-conflict view import `@loomtiq/ui/form`. That entry must not import AG Grid, and it must not be imported from the shell entry.

- Load a page on demand with `lazyWithReload` from `src/shell/lazy-reload.ts`, not `lazy`, so a tab left open across a deploy reloads once. Never for a dialog or panel over a page.
- Visible UI copy is a key in `platform/i18n/src/en.ts`. English only. No language menu.
- Format instants in the branch time zone with `src/datetime/format.ts`. Do not add date-fns or luxon.
- AG Grid stays behind `@loomtiq/ui/grid`. It is Community only. The server-side adapter is the page model or the infinite row model, not Enterprise SSRM.
- Do not add a component library, form library, or icon package that technical plan D21 does not name.
- Product code may not import `antd` or use its `ant-*` class names or `--ant-*` variables; lint and a stylesheet scan in `tools/workspace-plugin` enforce it. Antd-specific styling lives here or in `platform/schema`. When a screen needs a bare control, wrap it in `src/components/controls.tsx` with narrow props that expose no Ant Design types.
- Per-tenant logo and accent administration is not built. Do not add an accent gate here.
- Every kit story is checked with axe in the unit tests, in jsdom, against a baseline that may only shrink (`src/stories/axe`). A new stories file needs a three-line `<Name>.axe.spec.ts` there; copy one. `@storybook/addon-a11y` stays for local runs in a real browser.
