## Description
<!-- What does this PR do and why? -->


**Type of change:** <!-- Feature / Bug Fix / Refactor / Chore / Docs -->

## Linked Issue
<!-- Every PR must be linked to a GitHub issue (story, bug or task). Use "Closes #123" so the issue closes automatically on merge. -->
Closes #

## General Checklist
- [ ] I have filled out all sections of this pull request template.
- [ ] This PR is small and only covers one change (one story / bug / task).
- [ ] This PR contains no file or class renaming mixed with code changes.
- [ ] The branch name includes the issue number (`feature/123-short-name`, `bugfix/123-short-name`) and the PR title starts with it (`#123: ...`).
- [ ] I have self-reviewed my own diff before requesting review.
- [ ] I have read every line of this diff and can explain it.
- [ ] It passes the junior test (R25).
- [ ] I have requested at least two reviewers. Merging needs one approval from a code owner (branch protection).

## Code Quality
- [ ] Unit tests and linting pass for this PR.
- [ ] I have added or updated unit tests for the new or changed logic.
- [ ] I have thoroughly commented any code that has complex logic or multiple interacting parts.
- [ ] Any lint disable names the rule and gives a reason.
- [ ] No `console.log`, debug code or commented-out code is left behind.
- [ ] No secrets, passwords, API keys or `.env` values are committed.
- [ ] Errors are handled and logged properly (no silent failures).

## Database / Query Checklist
<!-- Required if this PR adds or changes any SQL query, ORM query or migration. Otherwise write "N/A". -->
- [ ] I have run `EXPLAIN ANALYZE` on every new or changed query and attached the output below.
- [ ] Every query uses an index (no unexpected sequential/full table scans on large tables).
- [ ] New indexes were added where needed, and unused/duplicate indexes were not introduced.
- [ ] Queries avoid N+1 patterns and `SELECT *`; large result sets are paginated.
- [ ] Migrations are forward-only: a merged migration is never edited, and a fix is a new migration (`AGENTS.md` rule 7). A change that breaks running code is split across releases (add first, remove later).

<details>
<summary>EXPLAIN ANALYZE output</summary>

```sql
-- Query 1:

-- Plan:

```
</details>

## Testing Evidence
<!-- Screenshots are mandatory. PRs without test evidence will not be approved. -->
- [ ] Each test case in the linked story is covered by a test that names it (for example `#123 TC1`), or is marked manual with its result attached.
- [ ] I have attached screenshots of the **unit test** results (passing, with coverage).
- [ ] I have attached screenshots of the **smoke test** results on the deployed environment.
- [ ] For UI changes, I have attached before/after screenshots.

**Unit test screenshots:**


**Smoke test screenshots:**


## Deployment Notes
- [ ] Dockerfile / CI / infrastructure changes have been reviewed by the DevOps team (or N/A).
- [ ] New environment variables or config are documented (or N/A).
- [ ] Documentation / README updated where needed (or N/A).
