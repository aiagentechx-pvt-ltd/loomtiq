# integration-file

Work only in this module. The public surface is `index.ts`. Domain code does not touch the disk; only `infra/folder-target.ts` does.

- Product module, tagged `integration:file`. It imports only `@loomtiq/integration`, `@loomtiq/contracts` and platform packages. Only the api host imports it, and adapters never import each other.
- Generic: no name of an external system here.
- **A document is released once.** Prepare it whole in `.work/<reference>/`, then move it out. Never rewrite a prepared document, never delete anything under `.work/<reference>/`, and never read a missing file as "not sent" (README, "Was it sent?").
- A send never makes the root or the connection's folder: a missing folder can be a share that is not mounted.
- A message to a person names the connection's folder, never the server's own path.
- Never change or round a value to make it fit a file. Refuse it as a `data` failure.
