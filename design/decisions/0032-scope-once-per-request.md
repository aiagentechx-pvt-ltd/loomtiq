# ADR-0032: Resolve the scope once per request, reuse it in the write path, allocate document numbers last

|           |                                                                                                                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 14 Dec 2026**: D1 to D4 as written, and the default for every question in "Decisions on open questions"; amended 24 Dec 2026 (Q5 names the statements of #529, which built the lock-first step Q6 left for later)          |
| Builds on | [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0017](0017-effective-dated-org-hierarchy.md) (the scope resolver reads the dated links on every call), [ADR-0025](0025-purchasing-and-goods-receipt.md) (the goods receipt number and its posting) |
| Changes   | No design file. `platform/write` (`README.md`, `AGENTS.md`) and the API host change in the PERF tasks, not here                                                                                                                                                        |
| Unblocks  | PERF-T03 (write path), PERF-T04 (request memo), PERF-T05; PERF-T06 and T07 for the goods-receipt posting                                                                                                                                                               |

## Context

The database load phase changes no feature. It removes statements and pool connections that a request does not need. The audit behind it found three costs that are decisions, not edits, because each touches the write path (rules 2 and 10) or the order of locks.

What the code does today, checked on `develop`:

- A write resolves the scope **twice**. `withScopedTransaction` resolves it before the transaction opens, to fill `app.branch_ids` and `app.company_ids` (`platform/tenancy/src/session.ts:24`). Then the pipeline resolves it again **inside** the open transaction: `executeWrite` at `platform/write/src/pipeline.ts:170`, `executeCommand` at `platform/write/src/command.ts:101`. Every nested command resolves once more, because `executeNested` runs `runCommandSteps`. A rejected command that is looked up again for a receipt (`peerReceipt`) opens one more resolved transaction.
- The org resolver reads its rows in a transaction of its own (`core/org/application/scope-resolver.ts`, `withTenantTransaction`). So a resolve inside an open write transaction takes a **second pool connection** while the first is held.
- One pool of 10 connections serves the access, org, inventory, purchasing and quality ports (`products/loomtiq/apps/api/src/app.module.ts:331-348`, `createPool` in `platform/db/src/client.ts:43`). Ten writes in flight, each holding one connection and waiting for a second, can all wait on each other until the connection timeout.
- A read request resolves the scope again in every module it touches. The permission guard already trusts `caller.scope` (`platform/write/src/guard.ts:30-43`), which each caller resolves on the server from the same verified auth.
- Five commands allocate their document number as their last step before their own row is written: purchase order (`purchase-order.ts:152`), expected receipt (`expected-receipt.ts:372`), gate pass (`gate-pass.ts:89`), material request (`raise-material-request.ts:86`) and inspection request (`create-request.ts:174`). The number series row is moved with one `UPDATE ... RETURNING` and stays locked until the transaction ends (`platform/numbering/src/application/series.ts:107-113`).
- Goods-receipt confirm allocates its number **before** it posts stock (`goods-receipt-confirm.ts:280`), because the number is the movement's source document code (line 107) and the default lot code (line 138).
- The application role sets `lock_timeout` to 3 s (`platform/db/src/roles.ts:9`).

## Decision

### D1. One resolve per scope per request

**Changes** the API host (`products/loomtiq/apps/api`, PERF-T04). No platform change.

- The host wraps the product scope resolver in a memo that lives for one HTTP request. The memo is held in `AsyncLocalStorage` and keyed by tenant id, user id and the assignment's level and id. The first ask resolves; every later ask in the same request gets the same answer. Concurrent asks share one promise.
- A failed resolve is not kept; the next ask tries again. Outside a request (workers, consumers, seed) there is no store, so there is no memo and every call resolves.
- **ADR-0017 still holds between requests.** "Nothing is cached" in its spike result 3 means no cache that outlives a request or waits for an invalidation. The memo ends with the request, so a reorganisation or a role change reaches a user on their next request, as it does today.
- **The org module keeps the plain resolver** (Q2). A company user who creates a branch and reads the branch list in the same request must see the new branch. A memo would hand the second read the scope from before the write. Every other module reads its scope once per request.
- **Rejected:**
  - Passing `principal.scope` through the request type of every module (about 12 modules): a contract and signature change in each, for the same saving.
  - A cache across requests with a time limit: a stale scope after a reorganisation or a role change, which ADR-0017 refused.

### D2. The write path never resolves inside its open transaction

**Changes** `platform/write` (`pipeline.ts`, `command.ts`, `guard.ts`; PERF-T03).

- `executeWrite` and `executeCommand` resolve the scope **once, before the transaction opens**, from the command's own verified `auth`, through the caller's resolver. With D1 the call costs nothing inside a request.
- That one scope sets `SET LOCAL` (instead of the second resolve in `withScopedTransaction`), fills `session.scope`, goes to nested commands through `executeNested`, and serves the receipt-recovery read. The permission guard tests against it too.
- A caller whose permission is `internal` (the owner top-up) has no `caller.scope`; it takes the same single resolve.
- Result: a write holds at most one pool connection, and a command with N nested commands asks the resolver once, not N + 2 times.
- **Rejected: trust `caller.scope`.** The write path would reuse whatever a module put in the caller. Rule 10 says a security check is not weakened for speed, and a module that resolves from another auth would widen a write silently. Resolving once from the command's own auth keeps the check in `platform/write`. PERF-T03 first confirms that every caller that sets `scope` resolves it from the same `auth`, and a test fails if one does not.
- **Rejected:** resolving inside the transaction through the same connection. The org resolver opens its own transaction, and a resolver that borrows a caller's transaction is an interface change to every implementation.

### D3. Document numbers are allocated as the last step that does not need them

**Changes** no code now. It records the rule for the PERF tasks and for new commands.

- A command allocates its number as late as its data allows, so the series row is locked for the shortest part of the transaction. The five commands in Context already do.
- **Exception: goods-receipt confirm.** Its number is the movement's source document code and the default lot code. A posted movement is never updated (rule 7), so the number cannot be written afterwards, and the series row stays locked for the whole posting (Q4).
- PERF-T03, T06 and T07 shorten that posting. A series per branch removes the contention between branches and stays with #370.
- **Risk:** two large confirmations in one company at the same time. The second waits on the series row and fails after the 3 s `lock_timeout`. It is accepted for now and measured in the M0 benchmark.
- **Rejected:** allocating after the posting and writing the number onto the movement later (rule 7).

### D4. Proof

**Changes** the tests of each PERF task.

- Each change is proven by a count: statements through `countingDatabase`, resolver calls through `countingResolver`, both from `@loomtiq/testing` (PERF-T01). No task writes a private counter.
- The count before the change goes in the pull request. The test asserts the count after it exactly.
- Index and read-shape tasks paste an EXPLAIN instead (Q11).

## Decisions on open questions

The CTO office accepted every default below on 14 Dec 2026.

| #   | Question                                                                        | Default                                                                                                                                                                                                                                                                                                                                                           | Alternative rejected                                     |
| --- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Q1  | Where the write path gets its scope                                             | Resolve once from the command's own `auth`, before the transaction opens, and pass it to nested commands inside `platform/write` (D2)                                                                                                                                                                                                                             | Trust `caller.scope` from each module                    |
| Q2  | A per-request memo, and the org module                                          | Memo in the host for every module except org (D1)                                                                                                                                                                                                                                                                                                                 | Principal scope through every module's request type      |
| Q4  | The goods-receipt number series row is locked during the whole posting          | Accept for now; T03, T06 and T07 shorten the posting; per-branch series in #370 (D3)                                                                                                                                                                                                                                                                              | Allocate after the posting, which rule 7 forbids         |
| Q5  | The multi-row stock increase: raw SQL or the builder                            | Raw, in `posting.sql-escape.ts`, as `increaseBalances`. The CTO office also confirms that `insert ... on conflict do update` locks rows in VALUES order, on which deadlock freedom depends. Amended 24 Dec 2026 (#529): the per-line `increaseBalance` is gone, and `lockOrCreateBalances` and `changeBalances` stand beside it for postings that also take stock | The builder with `sql` fragments for `excluded.qty_base` |
| Q6  | Batch postings that both take and add stock (transfer, production, reversal)    | Not in this phase. They need a lock-first step on every key in order, or a fallback to today's loop; that needs its own design                                                                                                                                                                                                                                    | Batch them now                                           |
| Q8  | Network calls inside transactions (session rotation, the employment exit claim) | Leave both. The first makes refresh-token rotation happen one at a time; the second makes each exit event handled exactly once                                                                                                                                                                                                                                    | Move them out; it needs a new protocol                   |
| Q12 | Read the six audit settings in one raw select                                   | Yes, in `session.sql-escape.ts`, fixed names, no input                                                                                                                                                                                                                                                                                                            | One read per setting, as today                           |

## Consequences

- **Code:** none in this change. PERF-T03 edits `platform/write`; PERF-T04 adds one file and wires it in `app.module.ts`. No new dependency, no migration, no contract.
- **Behaviour:** none. Every result, refusal, audit row and stored value stays as it is. The only difference is fewer resolver calls and one connection per write.
- **Risk of D1:** a request that changes the org and then reads scope through a memoised module sees the scope from before the change. No such route is known; PERF-T04 checks the host's routes and the org module stays plain.
- **Risk of D2:** a caller whose `scope` differed from its own resolve would now be checked against the resolved one. PERF-T03 checks every caller before coding.
- **Performance:** each task's gain is measured by D4 and written in its pull request.
- **Not in this change:** per-branch number series (#370), moving network calls out of transactions (Q8), batching of postings that take stock (Q6).

## Alternatives considered

| Option                                                        | Why not                                                                                         |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A longer pool                                                 | Hides the second connection and moves the wait to the database. The statements are still wasted |
| A scope cache with a time limit, shared across requests       | A stale scope after a reorganisation or a role change (ADR-0017)                                |
| Leave the in-transaction resolve and rely on the pool timeout | Under load, writes fail with a connection timeout that has nothing to do with their data        |
