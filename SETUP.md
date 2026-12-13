# Status Draft Guard — Forge setup & deploy runbook

Approval-staleness guard for Jira. When an approval completes, a workflow post
function snapshots the approved fields (scope, status, ETA). A workflow validator
on the completion transition blocks the transition when that evidence is missing
or stale. A trigger on every issue update compares live fields against the
snapshot and flags divergence (issue property + comment + issue panel verdict).
An issue action lets a user manually re-capture the snapshot.

The app is registered, deployed, and verified on a Jira Cloud demo site. This
runbook is owner/operator documentation for reproducing or maintaining that
setup. Judge-facing installation steps are in `JUDGES.md`.

The panel's `getReview` resolver only reads Jira facts and the KVS snapshot.
That does not make the app read-only: snapshot actions write to KVS, and the
issue-update trigger writes a verdict, an entity property and, on new divergence,
a Jira comment. The workflow validator blocks completion transitions directly when fresh approval evidence is missing or stale.

The trigger writes the Jira property first, then any required stale comment,
then the KVS verdict. A failed Jira write throws with operation and HTTP status
only, without advancing the stored verdict. A later qualifying issue update can
retry; there is no retry scheduler. If the comment succeeds but KVS persistence
fails, a later update can post it again.

## 0. Prerequisites

```bash
node --version        # Forge CLI 16.x requires ^22.23.4, ^24.22.1, or >=26.12.1
npm i -g @forge/cli@16.0.0   # or install locally with npm --prefix
forge --version
```

## 1. Log in (user-gated)

```bash
forge login
```

- Enter Atlassian account email.
- Paste an API token from https://id.atlassian.com/manage-profile/security/api-tokens
  (click **Create API token with scopes**, select **Forge** as the app, and keep
  the default recommended scopes unless intentionally narrowing them).
- Non-interactive alternative: `forge login --read-token` (pipe token on stdin).

## 2. Provision a demo site (user-gated)

```bash
forge site provision
```

Returns (or creates) a seeded cloud site with enterprise Jira, Jira Service
Management, Confluence, and Rovo. One active demo site per developer, 90-day
lifetime. JSM is what provides real approvals if you want the true approval UX;
a plain Jira company-managed project also works (treat any workflow transition
as "the approval").

Alternative: create a persistent dev site via https://go.atlassian.com/cloud-dev
and use `forge install --site <yoursite>.atlassian.net` instead of `--demo-site`.

## 3. Register the app (user-gated)

This repo was scaffolded by hand, so `forge create` is not needed — register
the existing manifest instead:

```bash
cd forge-app
forge register status-draft-guard
```

This rewrites `app.id` in `manifest.yml` with a real
`ari:cloud:ecosystem::app/<uuid>` (replacing the placeholder).
Register under the intended owner. For an already registered app, have its
owner grant the necessary contributor access and confirm the existing app ID
instead of registering a duplicate. Cloud site admin access is separate.

Equivalent path if starting from scratch instead of this scaffold:

```bash
forge create --template product-trigger     # backend trigger shell
# or: forge create → Jira → UI Kit → jira-issue-panel
# or: --template jira-workflow-postfunction  (post-function shell)
# or: --template jira-issue-panel-custom-ui / jira-issue-action-custom-ui
```

then copy `src/`, `static/`, `static-src/`, `manifest.yml` from this folder.

## 4. Build

```bash
npm ci           # Only for an authorized clean checkout without existing deps.
npm run build    # esbuild bundles static-src/app.js -> static/main/bundle.js
npm test         # 24 tests, including validator decisions and trigger write failures
```

## 5. Verify field mapping before enabling the workflow

The hackathon/judge configuration uses standard Jira fields so no custom field
creation is required:

| Guard field | Jira field | Override env var |
|-------------|------------|------------------|
| scope       | `labels`   | `FIELD_SCOPE_ID` |
| status      | `priority` | `FIELD_STATUS_ID` |
| eta         | `duedate`  | `FIELD_ETA_ID`   |

```bash
forge variables set FIELD_SCOPE_ID labels -e production
forge variables set FIELD_STATUS_ID priority -e production
forge variables set FIELD_ETA_ID duedate -e production
```

These environment variables are owner-controlled Forge deployment settings,
not per-install end-user configuration. A future project-level configuration
UI can make the mapping editable by judges/customers.

## 6. Deploy + install (user-gated)

```bash
forge lint                        # stop on manifest, scope or runtime issues
forge deploy
forge install --demo-site         # or: forge install --site your-site.atlassian.net --product Jira
```

`forge install` confirms the OAuth scopes (`read:jira-work`, `write:jira-work`,
`manage:jira-configuration`, `storage:app`) — accept, or pass `--confirm-scopes`.
Target an approved Jira test site and Forge environment. The app manifest
declares `nodejs22.x`; local Node tests don't validate Forge runtime behavior.
A site admin must approve installation and scopes. Confirm installation before
using the post function, and check app access to view issues and add comments.

## 7. Attach the validator and post function (user-gated, in Jira UI)

The Forge workflow modules do nothing until an admin adds them to transitions.
Use a company-managed project; the validator module does not support team-managed
projects.

1. Demo site → Jira → **Project settings → Workflows**.
2. Edit the workflow, select the transition that fires when approval completes
   (e.g. "Approve", or JSM's approval-driven transition).
3. **Post functions → Add post function** → pick
   "Status Draft Guard - snapshot approval".
4. Select the completion transition where fresh evidence is required (for the
   demo, "Done").
5. **Validators → Add validator** → pick
   "Status Draft Guard - fresh approval evidence".
6. Publish the draft workflow.

## 8. Verify end-to-end (user-gated, on the site)

1. Create an issue, set components / incident status / ETA.
2. Transition it through the approval step → post function stores
   `snapshot#<ISSUE-KEY>` in Forge KVS.
3. Edit status or ETA afterward → `avi:jira:updated:issue` trigger fires
   (allow up to ~3 min; platform event delivery is queued).
4. Expected: `verdict#<ISSUE-KEY>` in KVS, issue entity property
   `status-draft-guard` = `{status: needs_review, staleFields: [...]}`,
   a stale-fields comment, and the **Approval staleness** issue panel showing
   per-field chips.
5. Jira issue → **··· menu → Status Draft Guard** opens the modal; "Mark
   current fields approved" re-snapshots and clears the cached KVS verdict.
   The issue entity property is recalculated on the next qualifying issue
   update; previous comments are not removed.
6. Attempt the completion transition before re-approval. Expected: Jira blocks
   the transition and shows the validator error naming the stale fields.
7. Re-approve through the issue action, then retry the completion transition.
   Expected: the validator allows it when live fields match the new snapshot.

Debugging:

```bash
forge logs                      # tail function logs
forge tunnel                    # live-reload local code against the dev site
forge install list              # confirm installation
```

## What is not done here (user-gated or site-gated)

- `forge login` — needs your Atlassian API token.
- `forge register` — needs a logged-in account; writes the real `app.id`.
- `forge deploy` / `forge install` — need registration + a site.
- `forge site provision` — needs login.
- Custom field creation, workflow validator/post-function attachment, JSM approval
  configuration — in-product admin steps on the site.
- JSM approval note: JSM approvals are workflow-status driven. When the last
  approver approves, JSM transitions the issue — that transition is where this
  post function belongs. There is no dedicated "approval completed" Forge
  event; the post function (or `avi:jira:updated:issue` changelog status
  matching) is the correct hook.
