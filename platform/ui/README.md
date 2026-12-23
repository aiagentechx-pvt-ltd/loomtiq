# ui

Shared look and components for every loomtiq host. Ant Design 6, AG Grid Community, and the loomtiq theme (light and dark, compact and comfortable; technical plan D21).

This library currently ships the 29 P0 components (shell, master list, simple form, conflict, and deactivate). A component is added when a planned screen mockup draws it (see "The kit follows the design" in `AGENTS.md`).

## Public entries

| Import                      | What it loads                                            |
| --------------------------- | -------------------------------------------------------- |
| `@loomtiq/ui`               | Office shell, forms, lists, and the grid                 |
| `@loomtiq/ui/shell`         | Login shell, page frame, and catalog. No grid            |
| `@loomtiq/ui/layout-screen` | The Layout and colours screen. Load it from a lazy route |
| `@loomtiq/ui/grid`          | Grid wrapper only                                        |

Wrap screens in `UiKitProvider`. `timeZone` is the branch IANA zone. To change the zone alone inside an app that already has a kit root, use `BranchTimeZoneProvider` from `@loomtiq/ui/shell`. Dates on screen go through `formatBranchDate`, `formatBranchTime`, and `formatBranchDateTime`. Visible copy goes through `translate` and the English catalog in `src/i18n/en.ts`.

`UiKitProvider` also takes:

- `colorScheme`: `light`, `dark` or `system`. The default is `system`, which follows the operating system.
- `density`: `compact`, `comfortable`, `spacious` or `floor`. The default is `compact`.

The design rules are in `DESIGN.md`.

## Troubleshooting

| Symptom                                                     | Fix                                    |
| ----------------------------------------------------------- | -------------------------------------- |
| Your branch added keys to the old `en.ts` under `src/i18n/` | Move them to `platform/i18n/src/en.ts` |

## Calling the api from a module

Write a module's `http-*-api.ts` with `createScreenHttp(fetchImpl)` from `@loomtiq/ui/form`. `core/labelling/ui/http-labelling-api.ts` is the example and the first to use it; the older clients still have their own `send` and move over one by one.

- `read(path, { schema, failureMessage })` returns the parsed `data`, or throws `failureMessage` when the server refuses.
- `command(path, command, schema)` returns `{ ok: true, result }`, or `{ ok: false, failure }` when the server refused it.
- Every call sends its own `X-Request-Id`, which the api writes in its log.
- A call without a complete answer within 30 seconds throws a `RequestFailure` with the code `request_timeout`; one whose connection fails or is cut has the code `network_error`. The server may still have done the work, so this is never returned as a refusal: `useHeldCommand` keeps the command id, and sending again is safe. Leave the send button on after such a failure, and lock the fields with `LockedFields`.

## Stale page code after a deploy

After a deploy the hashed files of the old version are gone. A tab opened before it asks for a file that no longer exists, and the on-demand load fails.

- Load a page on demand with `lazyWithReload(importer)` instead of `lazy`. The first missing-file failure in a tab reloads it once; a second one within 30 seconds, any other error, or unavailable `sessionStorage` reaches the nearest error boundary.
- Call `installPreloadErrorReload()` once at app start to give Vite's `vite:preloadError` the same guard. It returns a function that removes the listener.
- Use it only for loads that happen when a person moves to another screen. Pages that hold edits already stop that move with `useBlocker`.
- Never use it for a dialog or panel that opens over a page. A reload there discards the page underneath.

## Accessibility check of the stories

The unit tests run axe on every story of the kit, in light and dark. There is one `src/stories/axe/<Name>.axe.spec.ts` per stories file, so Vitest spreads them over its workers. `stories-axe-baseline.json` lists the rules a story breaks today; it may only shrink.

- **What it sees:** structure, names, roles and ARIA of a story at the width it asks for (1440 px when it names none), after its first second. jsdom draws nothing, so colour contrast and visible focus are not checked; nor is what appears only after a click. Use the accessibility panel of `pnpm storybook` for those.
- **Left out:** the axe rule `region`. A component on its own has no page landmarks around it, so it fails for more than half of the stories.

| Failure                        | Fix                                                                   |
| ------------------------------ | --------------------------------------------------------------------- |
| "breaks the axe rule …"        | Fix the component or the story. Do not add it to the baseline         |
| "no longer breaks …"           | The problem is gone. Remove the rule from `stories-axe-baseline.json` |
| "is not a story"               | The story was renamed or deleted. Remove its entry from the baseline  |
| A stories file has no axe spec | Copy an existing `<Name>.axe.spec.ts` and change the name in it       |

## Commands

```bash
pnpm storybook
pnpm exec nx test ui
pnpm exec nx build ui
```

Storybook documents each P0 component.
