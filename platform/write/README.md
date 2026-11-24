# platform/write

One command pipeline for every table write.

`executeWrite` runs, in one transaction: permission, zod validation, scope from the session, the module rules hook, the optimistic version check, an optional where-used check, the write, then audit through `withAuditedTransaction`. Success returns `{ data }`. A warning adds `whereUsed`. Failure returns `{ code, message }`, with `fields` for `WRITE-001`, `conflict` for `WRITE-003`, and `whereUsed` for `WRITE-004`.

Where-used providers are read-only and run in that same transaction, after the version check and before the write. They take no extra locks. A block rolls the transaction back. A warning commits with the write. The version predicate stays in each repository `UPDATE`. The using side must reject a link to an inactive record in its own write.

The envelope schemas are also exported from `@loomtiq/write/envelope` so a web app can import them without the command runner. Command input schemas stay in the product contracts package.
