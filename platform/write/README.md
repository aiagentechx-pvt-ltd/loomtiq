# platform/write

One command pipeline for every table write.

`executeWrite` runs, in one transaction: permission, zod validation, scope from the session, the module rules hook, the optimistic version check, an optional where-used check, the write, then audit through `withAuditedTransaction`. The scope is found once, before the transaction opens (one resolve from its own `auth`, never `caller.scope`, which the permission guard also tests against), so a write holds one pool connection. Success returns `{ data }`. A warning adds `whereUsed`. Failure returns `{ code, message }`, with `fields` for `WRITE-001`, `conflict` for `WRITE-003`, and `whereUsed` for `WRITE-004`.

`executeCommand` is for multi-line commands that carry a `commandId` (ADR-0008). It runs permission, validation, then looks up `write.command_receipt`. The same id and payload hash return the stored result with no handler run and no new audit. A different hash or command type fails with `idempotency_conflict` (409). A new id runs the handler, audits its rows, inserts the receipt, and commits. A failure before the receipt leaves nothing, so a corrected retry runs normally. Two callers with the same new id race on the primary key; the loser re-reads the receipt and returns the winner's result.

When PostgreSQL aborts a transaction so that a concurrent one can finish (a deadlock, `40P01`, or a serialization failure, `40001`), both `executeWrite` and `executeCommand` fail with `write_conflict_retry` (409). Nothing was written, so the client may send the same command again with the same id. The server does not retry by itself.

`session.executeNested` runs another command inside the same open transaction and change set (when purchasing and inventory must commit or fail together). Each command keeps its own receipt and permission check. Use it only for that shared-transaction case; do not open a second transaction. Give the nested command `deriveCommandId(outerCommandId, purpose)` as its id, so a retry replays it.

Where-used providers are read-only and run in that same transaction, after the version check and before the write. They take no extra locks. A block rolls the transaction back. A warning commits with the write. The version predicate stays in each repository `UPDATE`. The using side must reject a link to an inactive record in its own write.

Receipts are kept for 90 days (`COMMAND_RECEIPT_RETENTION_DAYS`, ADR-0008 section 4). `pruneReceiptBatch(tx, now, { retentionDays, batchSize, keepCommandTypes })` deletes one batch of the session tenant's receipts older than the window, oldest first, and returns how many went; the defaults are 90 days and 1,000 rows, and a value that is not a positive whole number is refused. Receipts of the types in `keepCommandTypes` (`module.name`) are never deleted: the id of such a command comes from a document number, so the same document can send it again at any time. The caller opens the tenant transaction, repeats until a batch returns fewer rows than the batch size, and logs the count. Pruning writes no audit rows. The application role may delete receipts but never update or truncate them (`prunableTables` in `infra/migration.json`). After pruning, a retry of the same command id runs the command again instead of replaying. The web keeps a command whose answer was lost in the browser and offers it again for 7 days (`SEND_AGAIN_DAYS` in `platform/ui/src/commands/kept-commands.ts`), so the window must stay well above 7 days: a shorter one could post the same command twice.

The envelope schemas are also exported from `@loomtiq/write/envelope` so a web app can import them without the command runner. Command input schemas stay in the product contracts package.

## Glossary

| Term | Meaning |
| --- | --- |
| Receipt | One row in `write.command_receipt` keyed by `(tenant_id, command_id)` |
| Payload hash | SHA-256 of the validated command as canonical JSON |
| Retention window | How long a receipt is kept: 90 days from `created_at`. A receipt exactly at the cut-off stays |
| Kept command type | A `module.name` in `keepCommandTypes`: its receipts are never pruned, because its id can arrive again at any time |
| Replay | Same `commandId` and hash: return the stored result |
| Idempotency conflict | Same `commandId`, different hash or command type |
| Retryable conflict | `write_conflict_retry` (409): the database rolled the write back to let a concurrent one finish. It is not a judged answer, so `readCommandRefusal` throws `CommandNotJudgedError` with outcome `notJudged` |
| Id conflict | `idempotency_conflict` (409): the id has a receipt for another body. A client makes an id once per intent, so its first send was saved; a release that adds a field with a default makes the same body hash differently. `readCommandRefusal` throws `CommandNotJudgedError` with outcome `alreadySaved` |
| Nested command | A command run through `executeNested` inside another command's transaction |
| Judged answer | A coded 400, 404, 409 or 422, other than a retryable conflict or an id conflict, or `command_too_large` (413): the server refused the command, so a browser may drop its id. `readCommandRefusal` returns it, and throws `CommandNotJudgedError` for every other error answer |
| Derived command id | `deriveCommandId(outerCommandId, purpose)`: a UUIDv7-shaped id that is the same on every retry, for a nested command |

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `idempotency_conflict` on what looks like a retry | The validated body changed (including defaults), or the command type (`module.name`) differs |
| Replay returns a thrown Error naming the command id | The stored `result` no longer matches `resultSchema` |
| Handler ran twice for one id | The first call never inserted a receipt (it threw); that is expected |
| A retry long after the first call ran the command again | The receipt was older than the retention window and `pruneReceiptBatch` deleted it; the command itself must reject a repeat (a unique key on its document). If its id comes from a document number, list it in the host's `keepCommandTypes` |
| `write_conflict_retry` keeps coming back for one pair of commands | They lock the same rows in opposite order. The error's `cause` is the driver error; take the locks in one sorted order in the module |
| `AUTH-005` on a known id | Permission is checked before replay, so a result is never leaked |
| A nested command fails with `idempotency_conflict` | The inner `commandId` was already used with other content |
| A unique violation is not recognised as your constraint | Check the constraint name in `schema.ts`; `isUniqueViolationOn` matches that name on the driver error, not the English message. `refuseUniqueViolation` wraps a write and calls your refusal for that constraint |
| The architecture spec says a schema setting or `drizzle.config.ts` is missing | List every schema file of the module as a quoted path in `schema` of its `infra/drizzle.config.ts`, with no variable or spread. The check that only a module's `infra/` writes its tables reads that list |

