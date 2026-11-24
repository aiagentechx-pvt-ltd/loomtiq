# ADR-0001: loomtiq is a new, industry-neutral platform monorepo

| | |
| --- | --- |
| Status | Accepted by the owner, 24 Nov 2026 |

## Context

We are building a modular monolith to replace the systems that apparel clients run today. The architecture we want is known: a platform with 21 projects including IAM, UI, schema-driven screens, money, quantity, numbering, jobs, rules, files and migration, plus an apparel domain design.

The owner also wants one platform that can serve several manufacturing industries (apparel, paints, others), not one more apparel-only product.

## Decision

1. Create a new monorepo, **loomtiq**: Nx, pnpm, TypeScript, NestJS, React, PostgreSQL 16, Drizzle, zod and Expo.
2. Keep every product, industry and client name out of the platform ([platform plan §4](../platform-plan.md#4-platform-conventions)).
3. Build the apparel edition from the apparel design documents and UX documents.
4. Apply the engineering guides through [engineering standards](../engineering-standards.md).

## Consequences

- loomtiq starts with no released migrations, so a migration that names a database role can still be rewritten.
- Platform fixes are made once, in loomtiq. Whether another product later moves onto this platform is open question Q2 in the [platform plan](../platform-plan.md#10-open-questions-for-the-owner).

## Alternatives

| Option | Why not |
| --- | --- |
| Continue in an earlier apparel-only codebase | It carries company-wide and apparel-first assumptions that the owner wants to drop. |
| Restructure an existing apparel back end in place | Keeps a model of mutable balances, split ownership and free-text units, which [the inventory design](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids) shows is the root problem, and does not give tenant isolation in the database. |
| Build inside another industry's product as a second edition | That product's own rules forbid a second edition until 3 customers are live, and it is a separate proprietary repository. |
