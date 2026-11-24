# ADR-0007: Versioning and release

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |

## Context

Without a meaningful version, clients and support cannot tell which features or fixes a build contains. A tag on every push, a package version that is only a free-text label and a long-lived branch per environment all hide it. The engineering guides recommend Conventional Commits with automated releases.

## Decision

| Concern | Rule |
| --- | --- |
| Product version | One SemVer for the monorepo, `vMAJOR.MINOR.PATCH`. Every edition image built from a commit carries it. |
| Commits | Conventional Commits, checked by commitlint (husky hook and CI). |
| Releases | **release-please** keeps a release PR open on `main`. Merging it tags `vX.Y.Z` and updates `CHANGELOG.md`. |
| Images | Built once per commit and tagged with the version and git SHA. The same digest is promoted dev → rc → alpha → production (the `_promote.yml` workflow); production is restricted to the devops team. |
| Branches | Trunk-based on `main`; `feature/<issue>-<slug>`; `release/x.y` only for stabilisation and hotfixes, merged back. |
| Packs | Versioned independently (`apparel@1.4.0`). The tenant's pack version is configuration; an upgrade is explicit and previewed. |
| APIs | Additive within a major version. A breaking change gets a new versioned route, and the old one stays for at least one minor release. OpenAPI drift check in CI. |
| Database | Forward-only, checksummed migrations; expand-then-contract for zero-downtime releases. |
| Mobile | `versionName` = the app's SemVer; `versionCode` only increases. EAS build profiles per environment (dev, qa, uat, prod) on one trunk, with no environment branches. The server publishes the minimum app version per tenant. Over-the-air updates only for JavaScript-only changes within the same native runtime version. |

## Consequences

- Support can match any running build to a changelog entry.
- Developers must write Conventional Commit messages; the hook and CI enforce it.
- Mobile releases need an Expo/EAS account and signing keys held in CI secrets only.

## Alternatives

| Option | Why not |
| --- | --- |
| semantic-release | Also fine. release-please is chosen because the release PR gives a review point before tagging. |
| Versions per package (changesets) | Editions deploy as one image; per-package versions add noise without benefit. |
