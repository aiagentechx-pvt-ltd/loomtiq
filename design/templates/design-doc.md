# <Title>: design

| | |
| --- | --- |
| Status | Draft / In review / Approved / Superseded |
| Author(s) | |
| Reviewers | Module owner(s), CTO office, security champion (if §8 applies) |
| PR/FAQ | Link (required for a new edition or a major capability) |
| Related ADRs | |

Keep it short. A reviewer should finish it in 20 minutes. Delete any section that doesn't apply and say why in one line.

## 1. Summary

The problem and the proposed solution in at most 5 sentences.

## 2. Context and evidence

What is true today, with evidence: data, file paths, measurements, incidents. Assumptions are marked as assumptions.

## 3. Goals and non-goals

| Goals | Non-goals |
| --- | --- |
| | |

## 4. Design

- Model and data (tables, ownership, which module owns what)
- Commands, queries and events (contracts follow [engineering standards §9](../engineering-standards.md#9-api-design))
- Rules and invariants the design guarantees
- What is industry or client configuration (packs, settings, flags) and what is code

## 5. Service levels

Which user journeys this affects, and their SLO targets. Design volumes and how they were measured or estimated.

## 6. Failure modes

| What fails | Effect on a factory | Detection | Mitigation |
| --- | --- | --- | --- |
| | | | |

Include: database slow or failing over, IAM down, a network loss at the factory, duplicate or late messages, a bad release.

## 7. Rollout and rollback

- Feature flag(s), with owner and expiry date
- Rings: internal, then pilot factory, then wider
- Schema changes: expand, migrate, contract, in separate releases
- How to roll back, and what happens to data written in the meantime

## 8. Threat model (STRIDE)

Required if the design touches auth, tenancy, files, integrations, devices or money.

| Threat | Example here | Control |
| --- | --- | --- |
| **S**poofing | | |
| **T**ampering | | |
| **R**epudiation | | |
| **I**nformation disclosure | | |
| **D**enial of service | | |
| **E**levation of privilege | | |

## 9. Testing

Unit, integration and end-to-end. Property or simulation tests for invariants. Load tests against §5.

## 10. Operations

Metrics, dashboards, alerts, runbooks, and who is on call.

## 11. Alternatives considered

| Option | Why not |
| --- | --- |
| | |

## 12. Open questions

| Question | Owner | Needed by |
| --- | --- | --- |
| | | |
