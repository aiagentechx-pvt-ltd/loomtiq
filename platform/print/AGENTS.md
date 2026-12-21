# print

Work only in this folder. It is `tier:platform` with `runtime:server`: do not import product or core domain modules. The public surface is `src/index.ts`.

- Rendering is pure (`template.ts`, `escape.ts`, `render-zpl.ts`): no sockets, no clock, no I/O. A template and values go in; one ZPL string comes out.
- `createGuardedSender` is the only way to a printer. Never export `writeBytes`, and never add a second path to a socket.
- An outcome is `failed` only when no byte can have reached the printer. After the connection opens it is `sent` or `unknown`.
- Every value written into ZPL goes through `escapeFieldData`, or is refused. Never build a `^FD` by hand.
- Positions come from `toDots` only. Millimetres stay decimal strings (rule 3).
- `labelTemplateSchema` is also the pack topic shape: change it only with the planner.
- A new ZPL rule goes in the README list, marked checked or from memory.
