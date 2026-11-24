# Readability guide

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Who reads it | Every author and reviewer, starting in a developer's first week. Readability reviewers and the AI readability reviewer cite these rule IDs. |
| Programme | [Readability programme](readability.md) |
| Built from | the team's own `CLAUDE.md` and `AGENTS.md` ("How to work"), Google's engineering practices, and the AI-generated patterns we most want to stop |

**The goal.** A developer in their first three months can change any module safely, using only the module's README and this guide. Code that fails that test is not done, however clever or complete it is.

**The rules apply to every line, whoever or whatever wrote it.** The person who opens a pull request owns every line in it.

**IDs are stable.** A rule is never renumbered and a retired ID is never reused, the same as ADRs. A new rule gets the next number.

## Naming

**R1. Use the domain's words, one term per concept.** Use the words the floor and the module README glossary use (bundle, docket, lay, lot, handling unit, work date). Never two names for one thing.
*Why:* a junior searches for the word the supervisor used.

```ts
// Bad
function processData(arr: Row[]) {}
// Good
function allocateRollsToLay(rolls: FabricRoll[]) {}
```

**R2. Names say what a value holds.** Booleans read as questions (`isReleased`, `hasOpenReservation`, `canAllocate`). Put the unit in the name when the type doesn't carry it (`timeoutMs`). Quantities and money use their platform types instead of a suffix.
*Why:* the reader shouldn't have to find the assignment to know what a variable means.

**R3. No empty names.** Not `data`, `tmp`, `obj`, `val` or `info`, and no `Manager`, `Helper` or `Util` classes. Name the thing, or the job. The lint rule also flags `const { data } = useQuery(…)`. That is intended: rename it at the destructuring (`const { data: availableLots } = …`).
*Why:* empty names hide what the code does. They are the most common sign of generated code.

## Functions and flow

**R4. Read top to bottom: guards first, return early.** Nesting goes at most three levels deep.
*Why:* the happy path should be the straight line down the page.

```ts
// Bad
if (lot) { if (lot.status === 'available') { if (qty.lte(lot.available)) { allocate(lot, qty); } } }
// Good
if (!lot) throw new LotNotFound(lotId);
if (lot.status !== 'available') throw new LotNotAvailable(lot.code, lot.status);
if (qty.gt(lot.available)) throw new InsufficientStock(lot.code, qty, lot.available);
allocate(lot, qty);
```

**R5. One function, one job.** If you need comments to mark stages ("// step 2: validate"), extract each stage into a named function.
*Why:* a short function with a good name explains itself, and it can be tested on its own.

**R6. At most three positional parameters; no boolean switches.** More parameters go in one named object. A boolean that changes what the function does means it should be two functions. This applies to functions and methods. **Constructors are exempt**: a NestJS service's constructor lists the providers it injects, and bundling them into an object would hide its dependencies.
*Why:* `post(movement, true, false)` can't be read at the call site.

```ts
// Bad
postMovement(lines, true, false);
// Good
postMovement(lines);
postMovementAllowingNegative(lines); // a separate, named path
```

**R7. No nested ternaries, no puzzle one-liners.** If a reader needs to decode it, write it out.
*Why:* short is not the same as simple.

**R8. No magic values.** Statuses, types and codes come from the `z.enum` in the contract. Limits, sizes and timeouts are named constants next to the code that uses them.
*Why:* `if (status === 3)` breaks silently when the list changes.

## Simplicity: the anti-slop rules

**R9. Build only what the task needs.** No option, parameter, interface, factory, generic, setting or abstraction "for later". An interface with one implementation needs a reason in a comment.
*Why:* speculative code is the main thing AI tools add. Someone has to read, test and maintain it, and it is usually wrong when "later" arrives.

```ts
// Bad: a strategy registry for the one strategy we have
interface AllocationStrategyFactory { create(kind: string): AllocationStrategy }
// Good
function allocateFifo(candidates: StockKey[], qty: Quantity): Allocation[] {}
```

**R10. Reuse before you write.** Look in the module, its core dependencies' `index.ts` and `platform/` first. Don't add a dependency for a few lines, and never add a second library for a job one library already does (dates, decimals, IDs).
*Why:* a re-implemented `chunk` or date helper drifts from the shared one and fixes don't reach it.

**R11. Trust the types; validate at the edge.** Inputs are validated once, with zod, where they enter (request, message, file row, scanned code). Inside, don't re-check what the types already guarantee.
*Why:* repeated defensive checks hide the real trust boundary and make every function longer.

```ts
// Bad: inside the domain, after zod has already parsed the command
if (!command || !command.lines || !Array.isArray(command.lines)) return;
// Good: no check; the parsed type guarantees it
for (const line of command.lines) { … }
```

**R12. Follow the pattern next to you.** Use the same layering, error style, naming and libraries as the surrounding module. A new pattern needs a design doc, not a pull request.
*Why:* consistency is what lets a junior move between modules.

**R13. Leave nothing behind.** No unused code, exports, files or dependencies. No commented-out code, debug logs, or TODO without an issue link.
*Why:* dead code is read as if it mattered. Git keeps the history.

## Types

**R14. Types state the contract.** No `any`, no `as` casts to quiet the compiler, no non-null `!`. Model states as discriminated unions, and handle every case in an exhaustive `switch`.
*Why:* the compiler is the cheapest reviewer we have. Every escape hatch switches it off for that line.

```ts
// Bad
const lot = lots.find((l) => l.id === id)!;
// Good
const lot = lots.find((l) => l.id === id);
if (!lot) throw new LotNotFound(id);
```

**R15. Exact values.** Quantities, money and dates use the platform types and rules (AGENTS.md rules 3 and 4). Never a JS `number` for a quantity, never `new Date()` in domain code.
*Why:* a float or a wrong time zone gives wrong stock, silently.

## Errors

**R16. Errors name the thing and the value.** Throw a typed error that says what failed and with which values.
*Why:* the screen shows the message to a supervisor at 6 a.m. "Invalid data" tells them nothing.

```ts
// Bad
throw new Error('Invalid data');
// Good
throw new InsufficientStock({ lot: 'L-0412', location: 'A-01-03', needed: '25 m', available: '18 m' });
```

**R17. Never swallow; catch only to handle.** No `catch` that only logs and rethrows. No `catch` that returns `null`, `undefined` or an empty list on failure. Log once, at the boundary.
*Why:* a swallowed error turns a clear failure into wrong data somewhere else.

## Comments and docs

**R18. Comments say why, never what.** Write the business rule, the constraint, or why the obvious approach is wrong. Never narrate the next line, the history ("changed to fix…") or decorate with banners.
*Why:* a comment that restates the code doubles the reading and goes stale. It is the second most common sign of generated code.

```ts
// Bad
// Loop over the lines and add the quantity
for (const line of lines) total = total.add(line.qty);
// Good
// Cut parts are counted per ply, so a lay of 40 plies yields 40 of each part.
const partsPerMarker = plies.times(partsInMarker);
```

**R19. Short docs where people look.** Each function exported from a module's `index.ts` has a one-line doc comment giving its purpose for callers: when to use it and what it guarantees, not how it works (R18). A new domain term goes into the module README's glossary. A pull request explains why in a few lines, without generated essays or emoji.
*Why:* juniors start from the README and the public API.

## Tests

**R20. A test name is a behaviour in domain words.** One behaviour per test, with arrange, act and assert visible.
*Why:* a failing test name should tell you what broke without opening the file.

```ts
// Bad
it('works', …);
// Good
it('refuses to issue stock that is hard-reserved for another order', …);
```

**R21. Test behaviour, not internals.** Go through the public API. Mock only at module or system boundaries. Never weaken an assertion to make a test pass. A large snapshot is never the only check.
*Why:* tests that mirror the implementation pass while the behaviour is wrong, and break on every refactor.

## Layers

**R22. Each layer does its job.**
- Controllers map HTTP to an application call and nothing more.
- Business rules go in `domain/`, and use cases in `application/`.
- Queries go in `infra/` repositories, named for what they return (`findAvailableLotsForItem`).
- Screens compose `platform/ui` components; their logic sits in hooks or the application client, not inline in JSX.

*Why:* a junior can find any rule by knowing which layer owns it.

**R23. No queries in loops.** Load in one query, or in chunks, and match in memory by key.
*Why:* N+1 queries pass in tests and collapse with production data.

## The change itself

**R24. One purpose, reviewable in one sitting.** No drive-by renames, reformatting or refactors (those go in their own pull request). The author has read every line of the diff and can explain it.
*Why:* a reviewer can only vouch for what they can hold in their head.

**R25. The junior test.** Could someone in their first three months change this safely, using only the module README and this guide? If not: simplify it, add the why-comment, or split it.
*Why:* this is the purpose of every other rule.

## Which rules the machine checks

The machine-checked rules are lint rules and other CI checks ([engineering standards §3](engineering-standards.md#3-lint-and-format)).

| Rule | Check |
| --- | --- |
| R3 | `id-denylist` for empty names (`data`, `tmp`, `obj`, `val`). Not `item`, which is a core domain word |
| R4 | `max-depth` 3 |
| R5 | `max-lines-per-function` 60; `sonarjs/cognitive-complexity` 15 |
| R6 | At most 3 parameters on functions and methods, not constructors. Core `max-params` has no constructor exemption, so this uses a `no-restricted-syntax` selector or the typescript-eslint rule's options. Check the exact configuration when it is written |
| R7 | `no-nested-ternary` |
| R13 | knip (unused files, exports and dependencies); `no-console` |
| R14 | `no-explicit-any`, `no-non-null-assertion`, `switch-exhaustiveness-check` |
| R15 | the domain rules banning `new Date()` and `parseFloat` |
| R10 | jscpd (copy-paste detection) |

Everything else is checked by reviewers and the AI readability reviewer.
