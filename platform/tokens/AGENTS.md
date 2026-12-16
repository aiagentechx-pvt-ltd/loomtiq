# tokens

Work only in this folder. It is `tier:platform` with `runtime:universal`: do not import product or core domain modules. The public surface is `src/index.ts`.

- A raw design value (colour, type, motion) belongs here.
- A `--lq-*` CSS variable name belongs in `platform/ui/src/theme/extra.ts`.
- antd token mapping belongs in `platform/ui/src/theme/themes.ts`.
