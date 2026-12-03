# INV-T33b: Simulation suite, part 2: the issue and production steps

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (tests) |
| Goal | The seeded simulation from INV-T33 also runs scrap, general issue, ship, issue to production and production report, and I1, I2, I3 and I5 still hold after every step |
| Contract | None new. The commands in `index.ts` |
| Generator | None |
| Copy this | INV-T33's step table (`stepRunners`) and an existing entry such as transfer; the command bodies in `tests/integration/sink.integration.spec.ts` and `production-report.integration.spec.ts` |
| Depends on | INV-T33 merged |
| Size | Small: about 200 lines of **test** code. **Stop rule: past 300, stop and tell the planner** |

**Design decisions**
1. **Add one entry per step kind** to `stepRunners`: scrap, general issue, ship, issue to production, production report (consumed and produced lines). Each entry is one small function (R5). Don't change the invariants or the run loop. If a step needs a harness change, stop and tell the planner.
2. **Quantities and refusals** follow INV-T33 decisions 4 and 5. Some draws must exceed the balance, so `insufficient_stock` also happens on these steps.
3. **A reversal step may now pick any of these movements.** Those whose type isn't reversible must be refused with `reversal_not_allowed` and change nothing.
4. **Keep the run time** within CO-Q5's budget: about 90 s for the file. If adding the steps pushes it past 120 s, lower `numRuns` and record both times in Done.
5. If the suite finds a real bug, **stop and report it with the seed and path**. Never weaken a check (rule 10).

**Files:** change `tests/integration/simulation/simulation-steps.ts` and, only if a new kind needs it, `invariants.integration.spec.ts`. Nothing outside `tests/integration/simulation/`.

**Acceptance criteria and tests** (`INV-T33b TC<n>`, integration)
- **TC1** I1, I2, I3 and I5 hold for every seed with the new steps in the table.
- **TC2** Across the seeds, each new step kind posts at least once. Assert this, so the new steps aren't vacuous.
- **TC3** (manual) The checks in README §3; record the suite's run time.

**Out of scope:** I6 and I7 (INV-T34); concurrency; fault injection; the nightly seed job.
