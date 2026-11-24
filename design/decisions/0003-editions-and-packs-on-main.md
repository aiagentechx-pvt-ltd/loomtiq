# ADR-0003: Industries and clients differ by editions and packs on `main`, not by branches

| | |
| --- | --- |
| Status | Accepted by the owner, 24 Nov 2026 |

## Context

The owner wants to customise for existing apparel clients as soon as the core is ready. One way is a separate branch per industry or client. Copied repositories and long-lived copies drift apart. Every core fix then has to be merged into every copy. The platform principle is "policy is data; no customer gets its own code".

## Decision

1. All editions and all clients ship from **`main`**.
2. Industry differences are **packs** (versioned configuration) and **edition modules** (code for industry-only processes).
3. Client differences are, in order of preference:
   - settings at any org level ([technical plan](../technical-plan.md) D31);
   - feature flags per tenant;
   - decision tables (`platform/rules`);
   - workflow configuration;
   - screen metadata (`platform/schema`).
   No client gets its own code.
4. `release/x.y` branches are cut only to stabilise a release or ship a hotfix. They are merged back to `main` and deleted after the next release.
5. If a client needs behaviour that none of the mechanisms in point 3 can express, the mechanism is extended in core, through an ADR, for every client.

## Consequences

- One codebase, one CI, one security patch path.
- Packs need their own versioning and an explicit tenant upgrade ([ADR-0007](0007-versioning-and-release.md)).
- Product management must turn client requests into configurable capabilities, which takes more design up front.

## Alternatives

| Option | Why not |
| --- | --- |
| Long-lived apparel branch | Drift; every core fix is merged by hand into the branch. |
| Branch per client | The highest drift cost; development, rollback and environment branches multiply and drift apart. |
