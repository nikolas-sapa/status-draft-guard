import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '@forge/api';
import { kvs } from '@forge/kvs';
import { reviewDraft, ReviewError } from '../src/review.js';
import { extractFacts, fieldConfig, normalizeEta } from '../src/fields.js';
import { checkApprovalStaleness, handler, onIssueUpdated, validateApprovalFreshness } from '../src/index.js';
import { fetchBlastRadius, issueAri } from '../src/graph.js';
import {
  buildSnapshot,
  evaluateStaleness,
  snapshotKey,
  verdictChanged,
  verdictKey,
} from '../src/guard.js';

const jiraFields = {
  components: [{ name: 'checkout' }, { name: 'payments' }],
  customfield_10031: { value: 'identified', id: '10001' },
  customfield_10032: '2026-01-15T12:30:00.000+0000',
};

const approvedFacts = {
  scope: ['checkout', 'payments'],
  status: 'identified',
  eta: '2026-01-15T12:30:00Z',
};


function mockUserGraph(t, graphImpl) {
  t.mock.method(api, 'asUser', () => ({
    requestTeamworkGraph: graphImpl || (async () => { throw new Error('graph offline in test'); }),
  }));
}

function graphResult(items) {
  return {
    data: {
      jiraWorkItemHierarchy: {
        edges: items.map((node) => ({ node })),
      },
    },
  };
}

test('extractFacts maps Jira components and custom fields to guard facts', () => {
  const facts = extractFacts(jiraFields);
  assert.deepEqual(facts, approvedFacts);
});

test('fieldConfig uses defaults and honors env overrides', () => {
  const defaults = fieldConfig({});
  assert.deepEqual(defaults, {
    scopeFieldId: 'components',
    statusFieldId: 'customfield_10031',
    etaFieldId: 'customfield_10032',
  });
  const custom = fieldConfig({ FIELD_STATUS_ID: 'customfield_20000' });
  assert.equal(custom.statusFieldId, 'customfield_20000');
  assert.equal(custom.scopeFieldId, 'components');
  const fields = { labels: ['api'], customfield_20000: 'monitoring', duedate: '2026-02-01' };
  const facts = extractFacts(fields, {
    scopeFieldId: 'labels',
    statusFieldId: 'customfield_20000',
    etaFieldId: 'duedate',
  });
  assert.deepEqual(facts, { scope: ['api'], status: 'monitoring', eta: '2026-02-01T00:00:00Z' });
});

test('extractFacts accepts plain-string option values and missing fields', () => {
  const facts = extractFacts({
    components: ['web'],
    customfield_10031: 'resolved',
  });
  assert.deepEqual(facts, { scope: ['web'], status: 'resolved', eta: null });
});

test('extractFacts rejects non-labelled field values', () => {
  assert.throws(() => extractFacts({ components: [{ weird: true }] }), ReviewError);
  assert.throws(() => extractFacts(null), ReviewError);
  assert.throws(() => extractFacts({ customfield_10032: 42 }), ReviewError);
});

test('normalizeEta canonicalizes Jira date and datetime formats', () => {
  assert.equal(normalizeEta('2026-01-15'), '2026-01-15T00:00:00Z');
  assert.equal(normalizeEta('2026-01-15T12:30:00.000+0000'), '2026-01-15T12:30:00Z');
  assert.equal(normalizeEta('2026-01-15T12:30:00.000+0200'), '2026-01-15T10:30:00Z');
  assert.equal(normalizeEta(null), null);
  assert.throws(() => normalizeEta('next friday'), ReviewError);
});

test('snapshot and verdict keys are prefixed per issue', () => {
  assert.equal(snapshotKey('INC-42'), 'snapshot#INC-42');
  assert.equal(verdictKey('INC-42'), 'verdict#INC-42');
  assert.throws(() => snapshotKey(''), ReviewError);
  assert.throws(() => verdictKey(7), ReviewError);
});

test('buildSnapshot validates facts and stamps metadata', () => {
  const snap = buildSnapshot(approvedFacts, {
    capturedAt: '2026-01-10T09:00:00Z',
    source: 'workflow-post-function',
  });
  assert.deepEqual(snap.values, approvedFacts);
  assert.equal(snap.capturedAt, '2026-01-10T09:00:00Z');
  assert.equal(snap.source, 'workflow-post-function');
  assert.throws(
    () => buildSnapshot({ scope: ['a'], status: ' closed ', eta: null }),
    ReviewError,
  );
});

test('aligned: live fields still match the approval snapshot', () => {
  const snap = buildSnapshot(approvedFacts);
  const outcome = evaluateStaleness(snap, structuredClone(approvedFacts));
  assert.equal(outcome.status, 'aligned');
  assert.deepEqual(outcome.staleFields, []);
  assert.ok(outcome.review.fields.every((f) => f.result === 'current'));
});

test('stale: a single diverged field is flagged', () => {
  const snap = buildSnapshot(approvedFacts);
  const current = { ...approvedFacts, status: 'monitoring' };
  const outcome = evaluateStaleness(snap, current);
  assert.equal(outcome.status, 'needs_review');
  assert.deepEqual(outcome.staleFields, ['status']);
  const statusField = outcome.review.fields.find((f) => f.field === 'status');
  assert.equal(statusField.result, 'stale');
  assert.equal(statusField.claim, 'identified');
});

test('stale: scope order is ignored but membership changes flag', () => {
  const snap = buildSnapshot(approvedFacts);
  const reordered = { ...approvedFacts, scope: ['payments', 'checkout'] };
  assert.equal(evaluateStaleness(snap, reordered).status, 'aligned');
  const grown = { ...approvedFacts, scope: ['checkout', 'payments', 'api'] };
  const outcome = evaluateStaleness(snap, grown);
  assert.equal(outcome.status, 'needs_review');
  assert.deepEqual(outcome.staleFields, ['scope']);
});

test('stale: multiple diverged fields are all flagged', () => {
  const snap = buildSnapshot(approvedFacts);
  const current = {
    scope: ['checkout'],
    status: 'monitoring',
    eta: '2026-01-16T00:00:00Z',
  };
  const outcome = evaluateStaleness(snap, current);
  assert.equal(outcome.status, 'needs_review');
  assert.deepEqual(outcome.staleFields, ['scope', 'status', 'eta']);
});

test('evaluateStaleness returns null when no snapshot exists', () => {
  assert.equal(evaluateStaleness(null, approvedFacts), null);
  assert.equal(evaluateStaleness({}, approvedFacts), null);
});

test('verdictChanged ignores repeats and notices real changes', () => {
  const v1 = { status: 'needs_review', staleFields: ['status'] };
  assert.equal(verdictChanged(null, v1), true);
  assert.equal(verdictChanged(v1, { ...v1 }), false);
  assert.equal(verdictChanged(v1, { status: 'needs_review', staleFields: ['status', 'eta'] }), true);
  assert.equal(verdictChanged(v1, { status: 'aligned', staleFields: [] }), true);
});

function stubValidator(t, { snapshot = buildSnapshot(approvedFacts), fields = jiraFields } = {}) {
  const issue = { id: '10042', key: 'INC-42' };
  t.mock.method(kvs, 'get', async (key) => {
    assert.equal(key, snapshotKey(issue.key));
    return snapshot;
  });
  t.mock.method(api, 'asApp', () => ({
    requestJira: async (path, options) => {
      assert.equal(options?.method ?? 'GET', 'GET');
      const url = new URL(path.value, 'https://jira.invalid');
      assert.equal(url.pathname, `/rest/api/3/issue/${issue.id}`);
      return Response.json({ fields });
    },
  }));
  return issue;
}

test('workflow validator allows aligned approval evidence', async (t) => {
  const issue = stubValidator(t);

  const result = await validateApprovalFreshness({ issue, modifiedFields: {} });

  assert.deepEqual(result, { result: true });
});

test('workflow validator blocks stale approval evidence with exact fields', async (t) => {
  const issue = stubValidator(t, {
    fields: {
      components: [{ name: 'checkout' }],
      customfield_10031: { value: 'monitoring', id: '10002' },
      customfield_10032: '2026-01-16T00:00:00.000+0000',
    },
  });

  const result = await validateApprovalFreshness({ issue, modifiedFields: {} });

  assert.equal(result.result, false);
  assert.match(result.errorMessage, /stale approval evidence/);
  assert.match(result.errorMessage, /scope/);
  assert.match(result.errorMessage, /status/);
  assert.match(result.errorMessage, /eta/);
  assert.match(result.errorMessage, /Re-approve/);
});

test('workflow validator blocks when approval evidence is missing', async (t) => {
  const issue = stubValidator(t, { snapshot: null });

  const result = await validateApprovalFreshness({ issue, modifiedFields: {} });

  assert.deepEqual(result, {
    result: false,
    errorMessage: 'Status Draft Guard: no approval snapshot exists. Capture approval evidence before completing this transition.',
  });
});

test('workflow validator includes transition-screen field updates', async (t) => {
  const issue = stubValidator(t, {
    fields: { ...jiraFields, customfield_10031: { value: 'monitoring', id: '10002' } },
  });

  const result = await validateApprovalFreshness({
    issue,
    modifiedFields: { customfield_10031: { value: 'identified', id: '10001' } },
  });

  assert.deepEqual(result, { result: true });
});

test('reused core: reviewDraft still classifies stale vs conflicting', () => {
  const approved = { scope: ['checkout'], status: 'identified', eta: '2026-01-15T12:00:00Z' };
  const current = { scope: ['checkout', 'payments'], status: 'monitoring', eta: '2026-01-15T12:30:00Z' };
  const stale = reviewDraft({ approved, current, claims: { status: 'identified' } });
  assert.equal(stale.status, 'needs_review');
  assert.equal(stale.fields[1].result, 'stale');
  const conflicting = reviewDraft({ approved, current, claims: { eta: '2026-02-01T00:00:00Z' } });
  assert.equal(conflicting.fields[2].result, 'conflicting');
});

test('getReview reads only for both stale and aligned issues', async (t) => {
  const issueKey = 'INC-42';
  const snapshot = buildSnapshot(approvedFacts);
  let status = 'monitoring';
  const get = t.mock.method(kvs, 'get', async (key) => {
    assert.equal(key, snapshotKey(issueKey));
    return snapshot;
  });
  for (const method of ['set', 'delete']) {
    t.mock.method(kvs, method, async () => assert.fail(`unexpected KVS ${method}`));
  }
  const requestJira = t.mock.fn(async (path, options) => {
    assert.equal(options?.method ?? 'GET', 'GET');
    const url = new URL(path.value, 'https://jira.invalid');
    assert.equal(url.pathname, `/rest/api/3/issue/${issueKey}`);
    assert.equal(url.searchParams.get('fields'), 'components,customfield_10031,customfield_10032');
    return { ok: true, json: async () => ({ fields: { ...jiraFields, customfield_10031: status } }) };
  });
  t.mock.method(api, 'asApp', () => ({ requestJira }));
  mockUserGraph(t, async () => graphResult([
    { id: 'ari:cloud:jira:c:issue/1', key: 'INC-9', summary: 'downstream', status: { name: 'Open' } },
  ]));

  const request = {
    call: { functionKey: 'getReview' },
    context: { cloudId: 'cloud-1', extension: { issue: { key: issueKey } } },
  };
  const changed = await handler(request);
  assert.equal(changed.outcome.status, 'needs_review');
  assert.deepEqual(changed.outcome.staleFields, ['status']);
  assert.deepEqual(changed.snapshot.values, approvedFacts);
  assert.equal(changed.current.status, 'monitoring');

  status = 'identified';
  const aligned = await handler(request);
  assert.equal(aligned.outcome.status, 'aligned');
  assert.deepEqual(aligned.outcome.staleFields, []);
  assert.equal(aligned.blastRadius.status, 'ok');
  assert.deepEqual(aligned.blastRadius.dependents.map((d) => d.key), ['INC-9']);
  assert.equal(get.mock.callCount(), 2);
  assert.equal(requestJira.mock.callCount(), 2);
});

test('Rovo action reports exact stale approval fields read-only', async (t) => {
  const issueKey = 'INC-42';
  t.mock.method(kvs, 'get', async (key) => {
    assert.equal(key, snapshotKey(issueKey));
    return buildSnapshot(approvedFacts, { capturedAt: '2026-01-10T09:00:00Z' });
  });
  const requestJira = t.mock.fn(async (path, options) => {
    assert.equal(options?.method ?? 'GET', 'GET');
    const url = new URL(path.value, 'https://jira.invalid');
    assert.equal(url.pathname, `/rest/api/3/issue/${issueKey}`);
    return { ok: true, json: async () => ({ fields: { ...jiraFields, customfield_10031: 'monitoring' } }) };
  });
  t.mock.method(api, 'asApp', () => ({ requestJira }));
  mockUserGraph(t, async () => graphResult([
    { id: 'ari:cloud:jira:c:issue/2', key: 'INC-10', summary: 'dependent work', status: { name: 'To Do' } },
    { id: 'ari:cloud:jira:c:issue/2', key: 'INC-10', summary: 'dependent work', status: { name: 'To Do' } },
  ]));

  const result = await checkApprovalStaleness({ issueKey, context: { cloudId: 'cloud-1' } });

  assert.equal(result.status, 'needs_review');
  assert.equal(result.blastRadius.status, 'ok');
  assert.equal(result.blastRadius.dependents.length, 1);
  assert.deepEqual(result.staleFields, ['status']);
  assert.equal(result.approved.status, 'identified');
  assert.equal(result.current.status, 'monitoring');
  assert.equal(requestJira.mock.callCount(), 1);
});

function stubIssueUpdate(t, { status = 'monitoring', propertyStatus = 204, commentStatuses = [] } = {}) {
  const issue = { id: '10042', key: 'INC-42' };
  const issuePath = `/rest/api/3/issue/${issue.id}`;
  const writes = [];
  let verdict;
  t.mock.method(kvs, 'get', async (key) => {
    if (key === snapshotKey(issue.key)) return buildSnapshot(approvedFacts);
    assert.equal(key, verdictKey(issue.key));
    return verdict;
  });
  t.mock.method(kvs, 'set', async (key, value) => {
    assert.equal(key, verdictKey(issue.key));
    writes.push('verdict');
    verdict = value;
  });
  t.mock.method(api, 'asApp', () => ({
    requestJira: async (path, options) => {
      const url = new URL(path.value, 'https://jira.invalid');
      const method = options?.method ?? 'GET';
      if (method === 'GET') {
        assert.equal(url.pathname, issuePath);
        return Response.json({ fields: { ...jiraFields, customfield_10031: status } });
      }
      if (method === 'PUT') {
        assert.equal(url.pathname, `${issuePath}/properties/status-draft-guard`);
        writes.push('property');
        return new Response(propertyStatus === 204 ? null : 'private error detail', { status: propertyStatus });
      }
      assert.equal(method, 'POST');
      assert.equal(url.pathname, `${issuePath}/comment`);
      writes.push('comment');
      return new Response('private error detail', { status: commentStatuses.shift() ?? 201 });
    },
  }));
  return { event: { issue }, writes, getVerdict: () => verdict };
}

test('onIssueUpdated rejects a failed property write before comment or verdict writes', async (t) => {
  const { event, writes, getVerdict } = stubIssueUpdate(t, { propertyStatus: 403 });

  await assert.rejects(onIssueUpdated(event), { message: 'Jira issue property PUT failed: 403' });
  assert.deepEqual(writes, ['property']);
  assert.equal(getVerdict(), undefined);
});

test('onIssueUpdated retries a failed comment on a later event and dedupes after success', async (t) => {
  const { event, writes, getVerdict } = stubIssueUpdate(t, { commentStatuses: [503, 201] });

  await assert.rejects(onIssueUpdated(event), { message: 'Jira stale comment POST failed: 503' });
  assert.deepEqual(writes, ['property', 'comment']);
  assert.equal(getVerdict(), undefined);

  await onIssueUpdated(event);
  assert.deepEqual(writes.slice(2), ['property', 'comment', 'verdict']);
  assert.equal(getVerdict().status, 'needs_review');
  assert.deepEqual(getVerdict().staleFields, ['status']);
  assert.deepEqual(getVerdict().approved, approvedFacts);
  assert.deepEqual(getVerdict().current, { ...approvedFacts, status: 'monitoring' });

  await onIssueUpdated(event);
  assert.deepEqual(writes.slice(5), ['property', 'verdict']);
});

test('onIssueUpdated persists an aligned verdict without commenting', async (t) => {
  const { event, writes, getVerdict } = stubIssueUpdate(t, { status: 'identified' });

  await onIssueUpdated(event);
  assert.deepEqual(writes, ['property', 'verdict']);
  assert.equal(getVerdict().status, 'aligned');
  assert.deepEqual(getVerdict().staleFields, []);
});

test('onIssueUpdated evaluates integration-made field drift', async (t) => {
  const { event, writes, getVerdict } = stubIssueUpdate(t);
  event.selfGenerated = true;

  await onIssueUpdated(event);

  assert.deepEqual(writes, ['property', 'comment', 'verdict']);
  assert.equal(getVerdict().status, 'needs_review');
  assert.deepEqual(getVerdict().staleFields, ['status']);
});

test('issueAri builds a graph ARI only from complete parts', () => {
  assert.equal(issueAri('cloud-1', '10042'), 'ari:cloud:jira:cloud-1:issue/10042');
  assert.equal(issueAri(null, '10042'), null);
  assert.equal(issueAri('cloud-1', null), null);
});

test('fetchBlastRadius separates dependents from context and dedupes', async () => {
  const calls = [];
  const requestGraph = async (query, variables) => {
    calls.push(variables.kinds);
    if (variables.kinds.includes('BLOCKS')) {
      return graphResult([
        { id: 'a', key: 'SDG-5', summary: 'blocked downstream', status: { name: 'Open' } },
        { id: 'a', key: 'SDG-5', summary: 'blocked downstream', status: { name: 'Open' } },
      ]);
    }
    return graphResult([
      { id: 'b', key: 'SDG-1', summary: 'parent epic', status: { name: 'In Progress' } },
    ]);
  };
  const result = await fetchBlastRadius({ cloudId: 'c', issueId: '100', requestGraph });
  assert.equal(result.status, 'ok');
  assert.equal(result.dependents.length, 1);
  assert.equal(result.dependents[0].key, 'SDG-5');
  assert.equal(result.related.length, 1);
  assert.deepEqual(calls, [['BLOCKS'], ['BLOCKED_BY', 'PARENT', 'CHILD', 'LINKED']]);
});

test('fetchBlastRadius falls back to minimal fields when rich query errors', async () => {
  let richCalls = 0;
  const requestGraph = async (query) => {
    if (query.includes('summary')) {
      richCalls += 1;
      return { errors: [{ message: 'unknown field summary' }] };
    }
    return graphResult([{ id: 'ari-only' }]);
  };
  const result = await fetchBlastRadius({ cloudId: 'c', issueId: '100', requestGraph });
  assert.equal(result.status, 'ok');
  assert.equal(richCalls > 0, true);
  assert.equal(result.dependents.length + result.related.length >= 1, true);
});

test('fetchBlastRadius degrades gracefully when graph is unreachable', async () => {
  const requestGraph = async () => { throw new Error('no grants'); };
  const result = await fetchBlastRadius({ cloudId: 'c', issueId: '100', requestGraph });
  assert.equal(result.status, 'unavailable');
  assert.match(result.reason, /no grants/);
  const missing = await fetchBlastRadius({ cloudId: null, issueId: null, requestGraph });
  assert.equal(missing.status, 'unavailable');
});

test('fetchBlastRadius unwraps fetch-like APIResponse objects', async () => {
  const requestGraph = async () => ({
    status: 200,
    json: async () => graphResult([{ id: 'x', key: 'SDG-7', summary: 'wrapped', status: { name: 'Open' } }]),
  });
  const result = await fetchBlastRadius({ cloudId: 'c', issueId: '100', requestGraph });
  assert.equal(result.status, 'ok');
  assert.equal(result.dependents[0].key, 'SDG-7');
});
