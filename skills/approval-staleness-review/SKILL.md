---
name: approval-staleness-review
description: Check whether approved Jira issue facts still match the live issue before completion.
allowed-tools: check-approval-staleness
---

# Approval staleness review

Use `check-approval-staleness` when the user asks whether a Jira issue is still approved, what changed since approval, whether it is safe to complete, or why Status Draft Guard blocked a completion transition.

The tool is read-only. It compares the stored approval snapshot with the live scope, status, and ETA fields.

Interpret results exactly:

- `aligned`: live fields still match the approval snapshot.
- `needs_review`: one or more approved facts drifted. Name each stale field and show approved versus current values.
- `no_snapshot`: no approval evidence exists yet. Tell the user to complete the configured approval transition or use the Jira issue action before relying on the guard.
- `missing_issue`: ask for an issue key or invoke the tool from a Jira issue context.

Never claim an issue is approved when the tool returns `no_snapshot` or `needs_review`. Do not treat the check itself as re-approval. Re-approval must happen through the configured Jira workflow or the Status Draft Guard issue action.
