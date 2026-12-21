# platform/write

One command pipeline for every table write.

`executeWrite` runs, in one transaction: permission, zod validation, scope from the session, the module rules hook, the optimistic version check, an optional where-used check, the write, then audit through `withAuditedTransaction`. The scope is found once, before the transaction opens (one resolve from its own `auth`, never `caller.scope`, which the permission guard also tests against), so a write holds one pool connection. Success returns `{ data }`. A warning adds `whereUsed`. Failure returns `{ code, message }`, with `fields` for `WRITE-001`, `conflict` for `WRITE-003`, and `whereUsed` for `WRITE-004`.

`executeCommand` is for multi-line commands that carry a `commandId` (ADR-0008). It runs permission, validation, then looks up `write.command_receipt`. The same id and payload hash return the stored result with no handler run and no new audit. A different hash or command type fails with `idempotency_conflict` (409). A new id runs the handler, audits its rows, inserts the receipt, and commits. A failure before the receipt leaves nothing, so a corrected retry runs normally. Two callers with the same new id race on the primary key; the loser re-reads the receipt and returns the winner's result.

`session.executeNested` runs another command inside the same open transaction and change set (when purchasing and inventory must commit or fail together). Each command keeps its own receipt and permission check. Use it only for that shared-transaction case; do not open a second transaction. Give the nested command `deriveCommandId(outerCommandId, purpose)` as its id, so a retry replays it.

Where-used providers are read-only and run in that same transaction, after the version check and before the write. They take no extra locks. A block rolls the transaction back. A warning commits with the write. The version predicate stays in each repository `UPDATE`. The using side must reject a link to an inactive record in its own write.

The envelope schemas are also exported from `@loomtiq/write/envelope` so a web app can import them without the command runner. Command input schemas stay in the product contracts package.

## Glossary

| Term | Meaning |
| --- | --- |
| Receipt | One row in `write.command_receipt` keyed by `(tenant_id, command_id)` |
| Payload hash | SHA-256 of the validated command as canonical JSON |
| Replay | Same `commandId` and hash: return the stored result |
| Idempotency conflict | Same `commandId`, different hash or command type |
| Nested command | A command run through `executeNested` inside another command's transaction |
| Judged answer | A coded 400, 404, 409 or 422: the server refused the command, so a browser may drop its id. `readCommandRefusal` returns it, and throws `CommandNotJudgedError` for every other error answer |
| Derived command id | `deriveCommandId(outerCommandId, purpose)`: a UUIDv7-shaped id that is the same on every retry, for a nested command |

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `idempotency_conflict` on what looks like a retry | The validated body changed (including defaults), or the command type (`module.name`) differs |
| Replay returns a thrown Error naming the command id | The stored `result` no longer matches `resultSchema` |
| Handler ran twice for one id | The first call never inserted a receipt (it threw); that is expected |
| `AUTH-005` on a known id | Permission is checked before replay, so a result is never leaked |
| A nested command fails with `idempotency_conflict` | The inner `commandId` was already used with other content |
| A unique violation is not recognised as your constraint | Check the constraint name in `schema.ts`; `isUniqueViolationOn` matches that name on the driver error, not the English message |

