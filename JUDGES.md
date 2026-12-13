# Status Draft Guard — judge setup

Status Draft Guard is a Forge app for Jira. It snapshots approved issue facts, detects later drift, and can block completion when the approval evidence is stale.

The demo configuration uses standard Jira fields, so no custom fields are required:

| Guard fact | Jira field |
|---|---|
| scope | labels |
| status | priority |
| ETA | due date |

## 1. Install

Install the production Forge app with the installation link supplied in the Devpost submission. A Jira site administrator must approve the requested scopes:

- `read:jira-work`
- `write:jira-work`
- `storage:app`

## 2. Use a company-managed project

The workflow validator module supports company-managed Jira projects. Create or choose a company-managed software project. Team-managed projects can still use the issue panel and manual issue action, but not the workflow validator.

## 3. Attach the workflow rules

In the company-managed project workflow:

1. Open the workflow editor for the project workflow.
2. Select the transition that represents approval or approval completion. In a simple demo this can be the transition into **In Progress**.
3. Add the post function/action **Status Draft Guard - snapshot approval**.
4. Select the completion transition, normally the transition into **Done**.
5. Add the validator **Status Draft Guard - fresh approval evidence**.
6. Publish the workflow draft.

In the new Jira workflow editor, conditions, validators, and post functions may all appear under transition **Rules**. Choose the same two Status Draft Guard entries there.

## 4. Run the proof

1. Create an issue.
2. Set labels to `checkout-release`, priority to `High`, and a due date.
3. Transition it through the approval/in-progress transition. The post function stores the approval snapshot in Forge KVS.
4. Change one or more tracked facts, for example add another label, change priority to `Highest`, or move the due date.
5. The issue-update trigger recalculates the verdict asynchronously, writes the `status-draft-guard` issue property, and comments when divergence first appears. Event delivery can take a few minutes.
6. Open the **Approval staleness** issue panel to inspect approved versus current facts.
7. Try to transition to **Done** before re-approval. Expected result: Jira blocks the transition and names the stale fields, for example `status approved High, now Highest`.
8. Open the issue action **Status Draft Guard** and choose **Mark current fields approved**.
9. Retry **Done**. Expected result: the transition succeeds because the live facts now match the new snapshot.

## 5. Rovo and MCP surface

The app also exposes a read-only Rovo action, **Check approval staleness**, through both a reusable Rovo skill and an MCP server.

Example prompt:

```text
Check whether SDG-2 still matches its approval snapshot. If anything drifted, show approved versus current values.
```

The tool is read-only. It reports `aligned`, `needs_review`, or `no_snapshot` and never re-approves the issue. Re-approval remains an explicit Jira workflow or issue-action decision.

For third-party MCP clients, an Atlassian admin may need to enable the app's MCP tool exposure under Atlassian Administration → Connected apps. Rovo must be enabled on the site for the skill surface.

## Troubleshooting

- If **Done** is blocked with `no approval snapshot exists`, the approval post function has not run for that issue. Check that it is attached to the correct transition and that the workflow was published.
- If the panel does not show a stale verdict immediately after an edit, wait for the asynchronous issue-update trigger and refresh.
- The validator itself reads current fields synchronously, so completion blocking does not depend on the asynchronous trigger.
- The app intentionally fails closed: if approval evidence cannot be verified, completion is blocked rather than silently allowed.
