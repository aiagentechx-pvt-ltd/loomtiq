# Deploy: the demo on the shared DigitalOcean host

Written by Claude Code (planner), 2 Dec 2026. The owner asked to deploy the demo with the `deploy` user. The owner accepted memory overcommit on the shared host, will add DNS from the entries Claude Code prepares, and approved the two product tasks below.

| Step | What | Who | State |
| --- | --- | --- | --- |
| 1 | The owner clicks through the demo flow locally (Confirm → Release → stock) | Owner | Waiting |
| 2a, 2b | [DEP-T01](DEP-T01-images.md) (a web image, image excludes, and image workflows for the API, web and IAM) and [DEP-T02](DEP-T02-first-owner.md) (create the first owner in production) | Cursor | Merged |
| 3 | The fresh GitHub export, reviewed by the owner, then pushed; Actions build the three images | Claude Code | After 1 and 2 |
| 4 | Infra repository changes, on a branch, approved by the owner before merge; the change set is in the [droplet runbook](../../runbooks/deploy-droplet.md) | Claude Code | After 3 |
| 5 | DNS (owner), secrets, deploy, migrate, first owner, demo seed: follow the live-steps checklist in the [droplet runbook](../../runbooks/deploy-droplet.md); each step needs the owner's approval | Owner + Claude Code | After 4 |

**Hosts:**

| Host | Serves |
| --- | --- |
| `loomtiq.aiopsxpert.com` | The web app; `/v1` and `/auth` route to the API on the same host |
| `api-loomtiq.aiopsxpert.com` | The API, for outside callers |
| `iam-loomtiq.aiopsxpert.com` | IAM |
