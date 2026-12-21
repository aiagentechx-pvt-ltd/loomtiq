# mobile-ui

Work only in this folder. It is `tier:platform` with `runtime:mobile`: do not import product or core domain modules, `@loomtiq/ui`, `antd` or a DOM API. The public surface is `src/index.ts`.

- Sizes and colours come from `@loomtiq/tokens` through `useMobileUi()`; do not copy the numbers. Words are `@loomtiq/i18n` keys; a new word goes in `platform/i18n/src/en.ts`.
- Parts take catalogue keys, not text. `catalogue.spec.ts` fails if a key is missing.
- Field-app screens import `react-native` view components from here only. A control a mockup draws and the kit lacks is added here, in its own task.
- Tests run with jest-expo: `pnpm exec nx test platform-mobile-ui`.
- Read `DESIGN.md` before building or reviewing a field screen.
