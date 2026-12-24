# csv

Work only in this folder. It is `tier:platform` with `runtime:universal`: do not import product or core domain modules. The public surface is `src/index.ts`.

The browser imports this package too: use no Node APIs (`Buffer`, `node:*`).
