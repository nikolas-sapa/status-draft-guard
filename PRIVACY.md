# Privacy Policy — Status Draft Guard

Last updated: December 12, 2026

Status Draft Guard is a Forge app for Jira Cloud built for the Atlassian Codegeist hackathon.

## What the app stores

When a Jira issue passes through a workflow transition that has the app's post function or approval action, the app stores a snapshot of selected issue field values (labels, priority, due date) plus timestamps and verdict state. Storage uses Atlassian Forge hosted storage (KVS) and Jira issue entity properties. All data remains on Atlassian's own infrastructure; the app is eligible for the Runs on Atlassian program and performs no network egress.

## What the app does not do

- No data is sent to any server outside Atlassian.
- No analytics, tracking, advertising, or cookies.
- No personal data beyond the Jira issue field values already visible to Jira users is collected.
- No credentials or tokens are stored in issue data.

## Data removal

Uninstalling the app removes access to Forge-hosted storage. Issue property data can be removed by site administrators at any time.

## Contact

For privacy questions about this hackathon project, contact the app owner through the support email listed in the Atlassian developer console distribution settings.
