# Status Draft Guard — Atlassian Codegeist entry

Approval-staleness guard for Jira. When an approval transition completes, a Forge workflow post function snapshots approved facts. A workflow validator blocks completion when those facts later drift. An issue-update trigger, issue panel, issue action, Rovo skill, and MCP tool expose the same verdict to the team. The panel and agent tool also consume the Teamwork Graph to report the blast radius of a stale approval: which downstream work items are blocked by the issue and therefore inherit the risk.

The live proof uses standard Jira fields so judges do not need custom fields:

| Guard fact | Jira field |
|---|---|
| scope | labels |
| status | priority |
| ETA | due date |

## Current status

Live Jira proof completed on `one-atlas-mgdx.atlassian.net` in project `SDG` on December 12, 2026.

- Workflow post function attached to **In Progress**.
- Workflow validator attached to **Done**.
- Test issue `SDG-2` captured an approval snapshot automatically.
- After scope, status, and ETA drifted, attempting **Done** returned HTTP 400 with exact stale-field evidence.
- After re-approval, **Done** succeeded.
- Temporary setup webtrigger and token were removed.
- Production Forge deployment succeeded as version `3.1.0` with least-privilege scopes.

Machine-readable proof: `evidence/live-jira-proof.json`.

## Main artifacts

| Path | What |
|---|---|
| `JUDGES.md` | judge installation and end-to-end proof instructions |
| `SETUP.md` | owner/operator deployment runbook |
| `manifest.yml` | Forge app manifest with least-privilege scopes |
| `src/` | post function, validator, trigger, action, resolver logic |
| `skills/approval-staleness-review/` | reusable Rovo skill |
| `src/graph.js` | Teamwork Graph blast radius (`jiraWorkItemHierarchy` curated query) |
| `evidence/live-jira-proof.json` | live workflow proof captured from Jira/Forge |

## Verification

```bash
npm install
npm test       # 28 tests
npm run build  # Custom UI bundle
forge lint     # requires Atlassian Forge CLI
```

Current local result: **28/28 tests passed**, build passed, Forge lint passed.

## Important distinction

The live Codegeist claims come from the installed Forge app, project `SDG`, issue `SDG-2`, and `evidence/live-jira-proof.json` — not from any simulator.
