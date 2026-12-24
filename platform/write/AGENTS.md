# platform/write

The single write path for every product. No product domain and no imports from `products/`.

A module calls `executeWrite` for one versioned record, or `executeCommand` when the contract has a `commandId` (ADR-0008). Both open one `withAuditedTransaction` inside the pipeline: the module does not open that transaction itself. `executeCommand` keeps a receipt so a retry with the same id and payload returns the stored result, and a different payload fails with `idempotency_conflict`. A command that needs another module's command uses `session.executeNested`, never a second transaction. A nested command's id is derived with `deriveCommandId`, never random. A write resolves its scope at most once, before its transaction, and never inside it: it resolves once from its own `auth` (never `caller.scope`), the permission guard tests against that scope, and the scope is passed to nested commands and the receipt recovery. The server sets `created_by`, `created_at`, `updated_by`, `updated_at`, and `version` on versioned rows. Records are deactivated, not deleted. Do not add OpenAPI, outbox events, or an Idempotency-Key header here.

Where-used providers are registered on `WhereUsedRegistry` and read through the caller's transaction. They do not take locks and they do not open a second transaction. The using side must reject a link to an inactive record in its own write.

The only delete of `command_receipt` is `pruneReceiptBatch`. A command whose id comes from something that can arrive again at any time, such as a document number, must be in the host's `keepCommandTypes`. Its receipts are kept for good, so its result schema must keep accepting old results.
