// Mock @forge/bridge for offline visual testing of the panel.
const scenario = new URLSearchParams(location.search).get('scenario') || 'stale';

const snapshots = {
  stale: {
    snapshot: {
      values: { scope: ['checkout-release'], status: 'High', eta: '2026-12-20T00:00:00Z' },
      capturedAt: '2026-12-12T21:06:14.399Z',
      source: 'workflow-post-function',
    },
    current: { scope: ['checkout-release', 'payments'], status: 'Highest', eta: '2026-12-21T00:00:00Z' },
    outcome: {
      status: 'needs_review',
      staleFields: ['scope', 'status', 'eta'],
      review: {
        fields: [
          { field: 'scope', result: 'stale' },
          { field: 'status', result: 'stale' },
          { field: 'eta', result: 'stale' },
        ],
      },
    },
    blastRadius: {
      status: 'ok',
      dependents: [
        { id: 'ari:cloud:jira:c:issue/101', key: 'SDG-11', summary: 'Update payment retry logic for new checkout flow', status: 'To Do' },
        { id: 'ari:cloud:jira:c:issue/102', key: 'SDG-12', summary: 'Notify customers of maintenance window', status: 'In Progress' },
      ],
      related: [
        { id: 'ari:cloud:jira:c:issue/100', key: 'SDG-5', summary: 'Q1 checkout reliability epic', status: 'In Progress' },
      ],
    },
  },
  aligned: {
    snapshot: {
      values: { scope: ['checkout-release'], status: 'High', eta: '2026-12-20T00:00:00Z' },
      capturedAt: '2026-12-12T21:06:14.399Z',
      source: 'workflow-post-function',
    },
    current: { scope: ['checkout-release'], status: 'High', eta: '2026-12-20T00:00:00Z' },
    outcome: {
      status: 'aligned',
      staleFields: [],
      review: {
        fields: [
          { field: 'scope', result: 'current' },
          { field: 'status', result: 'current' },
          { field: 'eta', result: 'current' },
        ],
      },
    },
    blastRadius: {
      status: 'ok',
      dependents: [
        { id: 'ari:cloud:jira:c:issue/101', key: 'SDG-11', summary: 'Update payment retry logic', status: 'To Do' },
      ],
      related: [],
    },
  },
  empty: {
    snapshot: null,
    current: { scope: ['checkout-release'], status: 'High', eta: null },
    outcome: null,
    blastRadius: { status: 'ok', dependents: [], related: [] },
  },
};

export async function invoke(fnKey) {
  if (fnKey === 'getReview') return snapshots[scenario] || snapshots.stale;
  if (fnKey === 'snapshotNow') return snapshots[scenario] || snapshots.stale;
  throw new Error('unknown fn ' + fnKey);
}

export const view = {
  getContext: async () => ({ cloudId: 'mock-cloud-id' }),
};
