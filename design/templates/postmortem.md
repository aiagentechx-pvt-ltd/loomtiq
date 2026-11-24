# Postmortem: <short title>

| | |
| --- | --- |
| Incident | Link to the incident issue |
| Severity | Sev1 / Sev2 |
| Date and duration | Start and end time (UTC and the factory's local time) |
| Tenants and factories affected | |
| Author | Incident commander, or a delegate |
| Status | Draft / Reviewed / Actions closed |

**Blameless.** We ask what made the failure possible, not who made a mistake. Name systems and decisions, not people.

## 1. Summary

What happened and what it cost the factory, in 3–5 sentences. Say what stopped: scans, shipments or labels.

## 2. Impact

Users and factories affected, time without service, stock or data affected, error budget used, and client commitments missed.

## 3. Timeline

| Time (UTC) | Event |
| --- | --- |
| | Detected (how: alert, a user, a client) |
| | Mitigated |
| | Resolved |

## 4. Root causes and contributing factors

Ask "why" until the answer is a missing safeguard. There is usually more than one cause.

## 5. What went well, and what went badly

## 6. Action items

Each action is an issue with one owner and a due date. Prefer actions that remove a whole class of failure (a test, a lint rule, a limit, an automation) over "be more careful".

| Action | Type (prevent / detect / mitigate) | Owner | Issue | Due |
| --- | --- | --- | --- | --- |
| | | | | |

## 7. Lessons for other teams
