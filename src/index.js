import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { makeResolver } from '@forge/resolver';
import { extractFacts, fieldConfig, fieldIds } from './fields.js';
import { fetchBlastRadius } from './graph.js';
import {
  buildSnapshot,
  evaluateStaleness,
  ISSUE_PROPERTY_KEY,
  snapshotKey,
  verdictChanged,
  verdictKey,
} from './guard.js';

const issueRef = (issue) => issue?.id || issue?.key;
const issueName = (issue) => issue?.key || issue?.id;

async function fetchIssueFields(issueId) {
  const config = fieldConfig();
  const fields = fieldIds(config).join(',');
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueId}?fields=${fields}`);
  if (!res.ok) {
    throw new Error(`issue ${issueId} fetch failed: ${res.status}`);
  }
  const data = await res.json();
  return { fields: data.fields, config, issueId: data.id };
}

async function fetchIssueFacts(issueId) {
  const { fields, config } = await fetchIssueFields(issueId);
  return extractFacts(fields, config);
}

async function captureSnapshot(issueKey, issueId, source) {
  const values = await fetchIssueFacts(issueId);
  const snapshot = buildSnapshot(values, {
    capturedAt: new Date().toISOString(),
    source,
  });
  await kvs.set(snapshotKey(issueKey), snapshot);
  await kvs.delete(verdictKey(issueKey));
  return snapshot;
}

function factText(value) {
  if (Array.isArray(value)) return `[${value.join(', ')}]`;
  if (value === null || value === undefined) return 'none';
  return String(value);
}

function staleDetail(field) {
  return `${field.field} approved ${factText(field.approved)}, now ${factText(field.current)}`;
}

export const validateApprovalFreshness = async ({ issue, modifiedFields = {} }) => {
  const issueKey = issueName(issue || {});
  if (!issueKey) {
    return {
      result: false,
      errorMessage: 'Status Draft Guard could not identify the issue. Transition blocked fail-closed.',
    };
  }
  try {
    const snapshot = await kvs.get(snapshotKey(issueKey));
    if (!snapshot) {
      return {
        result: false,
        errorMessage: 'Status Draft Guard: no approval snapshot exists. Capture approval evidence before completing this transition.',
      };
    }
    const { fields, config } = await fetchIssueFields(issueRef(issue));
    const current = extractFacts({ ...fields, ...(modifiedFields || {}) }, config);
    const outcome = evaluateStaleness(snapshot, current);
    if (!outcome || outcome.status !== 'needs_review') return { result: true };
    const details = outcome.review.fields
      .filter((field) => field.result !== 'current')
      .map(staleDetail)
      .join('; ');
    return {
      result: false,
      errorMessage: `Status Draft Guard: stale approval evidence (${details}). Re-approve the current facts before completing.`,
    };
  } catch (err) {
    console.error(`approval validation failed for ${issueKey}:`, err);
    return {
      result: false,
      errorMessage: 'Status Draft Guard could not verify approval evidence. Transition blocked fail-closed.',
    };
  }
};

export const snapshotApproval = async (event) => {
  const issueKey = issueName(event.issue);
  const snapshot = await captureSnapshot(
    issueKey,
    issueRef(event.issue),
    'workflow-post-function',
  );
  console.log(
    `approval snapshot stored for ${issueKey}: ${JSON.stringify(snapshot.values)}`,
  );
};

function adfDoc(text) {
  return {
    version: 1,
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

async function flagOnIssue(issueId, issueKey, outcome, snapshot, current) {
  const verdict = {
    issueKey,
    status: outcome.status,
    staleFields: outcome.staleFields,
    checkedAt: new Date().toISOString(),
  };
  const previous = await kvs.get(verdictKey(issueKey));
  const propertyResponse = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueId}/properties/${ISSUE_PROPERTY_KEY}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(verdict),
    },
  );
  if (!propertyResponse.ok) throw new Error(`Jira issue property PUT failed: ${propertyResponse.status}`);
  if (outcome.status === 'needs_review' && verdictChanged(previous, verdict)) {
    const stale = outcome.staleFields.join(', ');
    const commentResponse = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueId}/comment`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          body: adfDoc(
            `Status Draft Guard: the approval snapshot no longer matches live fields ` +
              `(stale: ${stale}). Re-approve or update the issue to clear this flag.`,
          ),
        }),
      },
    );
    if (!commentResponse.ok) throw new Error(`Jira stale comment POST failed: ${commentResponse.status}`);
  }
  await kvs.set(verdictKey(issueKey), { ...verdict, approved: snapshot.values, current });
}

export const onIssueUpdated = async (event) => {
  const issueKey = issueName(event.issue);
  const snapshot = await kvs.get(snapshotKey(issueKey));
  if (!snapshot) return;
  const current = await fetchIssueFacts(issueRef(event.issue));
  const outcome = evaluateStaleness(snapshot, current);
  if (!outcome) return;
  await flagOnIssue(issueRef(event.issue), issueKey, outcome, snapshot, current);
};

const contextIssueKey = (context) =>
  context.extension?.issue?.key || context.extension?.issue?.id;

async function panelPayload(issueKey, cloudId) {
  const snapshot = await kvs.get(snapshotKey(issueKey));
  const { fields, config, issueId } = await fetchIssueFields(issueKey);
  const current = extractFacts(fields, config);
  const blastRadius = await fetchBlastRadius({ cloudId, issueId: issueId || issueKey });
  return {
    snapshot: snapshot || null,
    current,
    outcome: evaluateStaleness(snapshot, current),
    fieldsConfigured: fieldIds(config),
    blastRadius,
  };
}

const resolverCloudId = (context, payload) =>
  context?.cloudId || context?.tenant?.cloudId || payload?.cloudId || null;

export const handler = makeResolver({
  getReview: async ({ context, payload }) => {
    const issueKey = contextIssueKey(context);
    return panelPayload(issueKey, resolverCloudId(context, payload));
  },
  snapshotNow: async ({ context, payload }) => {
    const issueKey = contextIssueKey(context);
    await captureSnapshot(issueKey, issueKey, 'issue-action');
    return panelPayload(issueKey, resolverCloudId(context, payload));
  },
});

export const checkApprovalStaleness = async (payload = {}) => {
  const issueKey = payload.issueKey || payload.context?.jira?.issueKey;
  if (!issueKey) {
    return { status: 'missing_issue', error: 'Provide a Jira issue key or invoke this tool from an issue context.' };
  }
  const cloudId = payload.context?.cloudId || payload.context?.tenant?.cloudId || null;
  const snapshot = await kvs.get(snapshotKey(issueKey));
  const { fields: jiraFields, config, issueId } = await fetchIssueFields(issueKey);
  const current = extractFacts(jiraFields, config);
  const outcome = evaluateStaleness(snapshot, current);
  if (!snapshot || !outcome) {
    return {
      issueKey,
      status: 'no_snapshot',
      message: 'No approval snapshot exists for this issue. Complete the approval transition or use the Jira issue action first.',
      current,
    };
  }
  const blastRadius = await fetchBlastRadius({ cloudId, issueId: issueId || issueKey });
  return {
    issueKey,
    status: outcome.status,
    staleFields: outcome.staleFields,
    approved: snapshot.values,
    current,
    capturedAt: snapshot.capturedAt,
    source: snapshot.source,
    fields: outcome.review.fields,
    blastRadius,
  };
};

