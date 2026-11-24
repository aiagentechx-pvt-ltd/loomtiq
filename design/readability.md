# Readability programme: two-key review and the guard against sloppy code

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Rules | [Readability guide](readability-guide.md) (R1–R25). This document is the programme around the rules; it doesn't repeat them. |
| Read with | [Operating model §2](operating-model.md#2-building), [Engineering standards](engineering-standards.md) |

## 1. Why

- **AI tools write a lot of plausible code quickly.** Much of it is too long, speculative, duplicated, over-commented or over-defensive. DORA's 2025 research associates AI adoption with rising delivery instability.
- **The people who maintain this code will include juniors.** The code has to stay simple enough for them to change safely.
- **Google's answer to the same problem is "readability".** Every change needs two approvals: an **owner** who knows the domain, and a **readability** reviewer certified in the language. The reviewers are certified through a mentoring programme, so the gate also trains people. We adopt both halves: the gate and the training.

**One bar for every line.** The person who opens a pull request owns every line in it, whether a person, a template or an AI tool wrote it. We don't label AI-written code. Labels would suggest a lower or different standard, and the owner's rules forbid AI attribution.

## 2. Layers

**Prevention comes first.** Most sloppy code should never be written. Layer 0, the [development-time controls](ai-assisted-development.md), does that work: context, generators, a reference module, tests first, and hooks that check each file as it is written. Layers 1–3 below are backstops. When they keep finding the same problem, the fix belongs in layer 0.

| Layer | Who | Catches | Blocks merge? |
| --- | --- | --- | --- |
| 0. Prevention while writing | The AI tools' hooks and context (Claude Code, Cursor, Antigravity), the editor, generators | Most of what layers 1 and 2 would catch, before a pull request exists | It stops the assistant from finishing |
| 1. Machines | CI | What can be judged mechanically: length, depth, parameters, complexity, unused code, duplication, type escapes | Yes |
| 2. AI readability reviewer | A read-only agent, locally and in CI | Judgment calls a model is good at spotting: speculative abstractions, comments that restate code, defensive noise, empty names, tests that assert internals, departures from the surrounding pattern | No. Its findings are advice that cites rule IDs |
| 3. Two human keys | An **owner** (CODEOWNERS) and a **readability approver** | Owner: is this right for the domain? Readability: can a junior maintain it (R25)? | Yes, both are required |

The layers run in this order, so tokens and human time go only to what cheaper layers can't judge.

## 3. The two keys

**Owner key.** An approval from the module's code owner, through CODEOWNERS (already the practice).

**Readability key.** An approval from a member of the readability team for the files changed, enforced by a GitHub ruleset with the **required reviewer** rule (generally available since February 2026). The rule requires a number of approvals from named teams, for files matching patterns.

| Team | File patterns | Who, at the start |
| --- | --- | --- |
| `readability-typescript` | `**/*.ts`, `**/*.tsx` (API, web and mobile) | At least 2 people: tech leads and the CTO office |
| `readability-sql` | `**/*.sql-escape.ts`, `**/migrations/**` | The CTO office (already the review owner for raw SQL) |

**Excluded from the readability key:**

- generated files;
- `pnpm-lock.yaml`;
- drizzle-kit snapshots and journals;
- design documents.

These use negation patterns, which the rule supports.

**Mechanics to know:**

- **Plan.** Rulesets on private repositories need GitHub Pro, Team or Enterprise Cloud. That is part of open question Q1 (who owns the loomtiq org).
- **Authors can't approve their own work.** A certified author still needs another readability approver. This is stricter than Google, so start with at least two approvers per team, and add people through §5.
- **One person holding both keys.** Whether one approval from someone who is both a code owner and on the readability team satisfies both rules is **not yet verified**. Check it when the ruleset is set up in Phase 1. If it doesn't, two approvals are needed, which is fine at our size.

**Review conduct** (Google's engineering practices):

- First response within one working day.
- Approve once the change clearly improves the code's overall health, even if it isn't perfect.
- Label comments `must`, `should` or `nit`, and cite the rule ID.
- A disagreement about a rule goes to the guide's owner (the CTO office). The answer becomes a guide change, not a one-off ruling.

**PR template additions:**

- [ ] I have read every line of this diff and can explain it.
- [ ] It passes the junior test (R25).
- [ ] Any lint disable names the rule and gives a reason.

The existing lint template bans every disable comment. We relax that, matching [engineering standards §3](engineering-standards.md#3-lint-and-format).

## 4. Layer 1: what CI checks

The checks are listed in [engineering standards §3](engineering-standards.md#3-lint-and-format) and mapped to rule IDs in [the guide](readability-guide.md#which-rules-the-machine-checks). Two process checks are added:

- **Size.** A warning above about 400 changed lines, excluding generated files and lockfiles ([operating model §2](operating-model.md#2-building)).
- **New dependency.** Any change to a `package.json` dependency needs a platform-team approval (CODEOWNERS on `package.json` and `pnpm-lock.yaml`). That enforces R10.

**Existing code.** loomtiq has about 60,000 lines of platform code (the schema package alone is about 18,000). It was not written to these rules and will fail several of them (strict type-checked lint, function length, knip, jscpd).

- **New code** passes with zero violations from the first commit.
- **Existing paths** get a dated baseline file, listing only files that exist today, that may only shrink. CI fails if it grows or names a new file.
- Burning down the baseline is planned work in Phases 1 and 2, owned by the platform team. It is reported monthly, and the target is zero before general availability.

## 5. Layer 2: the AI readability reviewer

**Local.** `.claude/agents/readability-reviewer.md` is a read-only subagent. Authors run it in Claude Code on their diff before opening a pull request ("use the readability-reviewer subagent on my changes"), whichever tool wrote the code ([AI coding tools §4](ai-coding-tools.md#4-a-task-step-by-step)). It reports findings by rule ID and never edits files. The `code-reviewer` agent stays separate and checks correctness and the AGENTS.md rules.

**In CI.** The same agent runs through Anthropic's `claude-code-action@v1`:

- It runs when a pull request is marked ready for review, or on request through a label. It doesn't run on every push, which controls cost and skips drafts.
- It comments only on changed lines, with at most 10 findings, the most valuable first.
- It can't approve, push or commit.

```yaml
# .github/workflows/readability-review.yml (to add in Phase 1; check input names against the current docs first)
name: readability-review
on:
  pull_request:            # never pull_request_target with a PR-head checkout (OpenSSF Dangerous-Workflow)
    types: [ready_for_review, labeled]
permissions:
  contents: read
  pull-requests: write     # comments only
jobs:
  review:
    if: github.event.action == 'ready_for_review' || github.event.label.name == 'readability-review'
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@<pinned-sha>
        with:
          fetch-depth: 0
      - uses: anthropics/claude-code-action@<pinned-sha>   # v1
        with:
          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
          prompt: |
            Use the readability-reviewer subagent on pull request #${{ github.event.pull_request.number }}
            against origin/main. Post each finding as an inline comment on the changed line,
            citing the rule ID. At most 10 findings. Do not approve, push or change files.
          claude_args: --max-turns 30
```

**Operating points:**

- **Credentials and cost.** The key is the organisation's Anthropic API key in Actions secrets, billed to the engineering budget. Watch the cost per reviewed pull request monthly. The model is set by the agent file and the repository's Claude Code settings (Sonnet by default, with Opus as advisor); confirm current model names before pinning one.
- **Precision is measured.** Authors react to each finding: 👍 accepted, 👎 wrong. If precision falls below about 70%, the prompt or the guide is fixed.
- **When the bot is wrong.** A finding that is wrong more than once turns into a guide clarification, so the rule, not the bot, improves.

## 6. Earning readability (certification)

| Step | What happens |
| --- | --- |
| From week 1 | Every developer, junior or senior, **shadow-reviews**: they review pull requests against the guide and post their findings as comments. A readability approver confirms or corrects them. This is the training. |
| Nomination | When ready, the developer asks a readability approver to mentor them for certification. |
| Evidence | About 10 of their own pull requests merge with no `must` readability comments, and about 10 of their shadow reviews match what the mentor found. |
| Certification | The mentor and one other approver agree. The person joins the GitHub team; that membership is the record. |
| Keeping it | Approvers review the guide each quarter. An approver whose approvals keep needing rework is coached first, and removed if that doesn't help. |

The numbers are a starting point. Adjust them to the team size (open question Q10).

## 7. Metrics

| Metric | Use |
| --- | --- |
| Readability review response time (median) | Below one working day; otherwise certify more approvers |
| `must` readability comments per pull request, per author, over time | Should fall as people learn. A flat line means the training isn't working |
| Number of certified approvers per team | At least 2. The aim is that most mid-level developers are certified within a year |
| AI reviewer precision | At least 70% of findings accepted |
| Deployment rework rate (DORA) | The outcome we want to move ([operating model §6](operating-model.md#6-measuring)) |

## 8. What the guard catches, and what it doesn't

| Catches | Doesn't catch, and what does |
| --- | --- |
| Long, deep, complex and duplicated code; unused code; type escape hatches | Wrong business logic: the owner key, tests and acceptance suites |
| Speculative abstractions, empty names, comments that restate the code, defensive noise | Performance: load tests and SLOs |
| Code a junior couldn't maintain | Security flaws: threat models, SAST and review by the security champion |
| Departures from the surrounding pattern | Bad product decisions: PR/FAQs and design docs |

## 9. Not now

- **Written exams, per-language committees, readability for every file type.** Google needs these at its scale; we don't. Revisit if there are more than 5 teams or a third main language.

## 10. Sources

- [Google engineering practices: the standard of code review](https://google.github.io/eng-practices/review/reviewer/standard.html), [small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html) and [speed of code reviews](https://google.github.io/eng-practices/review/reviewer/speed.html)
- GitHub: [required review by specific teams in rulesets](https://github.blog/changelog/2025-11-04-required-review-by-specific-teams-now-available-in-rulesets/), [required reviewer rule generally available](https://github.blog/changelog/2026-02-17-required-reviewer-rule-is-now-generally-available/) and [available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) (plans: rulesets on private repositories need Pro, Team or Enterprise Cloud)
- Anthropic: [Claude Code GitHub Actions](https://code.claude.com/docs/en/github-actions)
- [Knip](https://github.com/webpro/knip) (unused files, exports and dependencies)
- DORA: [metrics history](https://dora.dev/guides/dora-metrics/history/) and the [RedMonk summary of the 2025 report](https://redmonk.com/rstephens/2025/12/18/dora2025/)

Background, not re-checked: Google's readability programme as described in *Software Engineering at Google* (code review chapter) and in public interviews. jscpd's threshold options: check its repository before configuring CI.
