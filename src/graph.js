import api from '@forge/api';

const HIERARCHY_QUERY = `query sdgBlastRadius($ari: ID!, $kinds: [JiraWorkItemHierarchyKind!]) {
  jiraWorkItemHierarchy(id: $ari, kinds: $kinds) {
    edges {
      node {
        ... on JiraWorkItem {
          id
          key
          summary
          status {
            name
          }
        }
      }
    }
  }
}`;

const FALLBACK_QUERY = `query sdgBlastRadiusFallback($ari: ID!, $kinds: [JiraWorkItemHierarchyKind!]) {
  jiraWorkItemHierarchy(id: $ari, kinds: $kinds) {
    edges {
      node {
        ... on JiraWorkItem {
          id
        }
      }
    }
  }
}`;

const DEPENDENT_KINDS = ['BLOCKS'];
const CONTEXT_KINDS = ['BLOCKED_BY', 'PARENT', 'CHILD', 'LINKED'];

async function runQuery(requestGraph, query, ari, kinds) {
  let result = await requestGraph(query, { ari, kinds });
  if (result && typeof result.json === 'function') {
    result = await result.json();
  }
  if (result?.errors?.length) {
    throw new Error(result.errors[0].message || 'teamwork graph query error');
  }
  const edges = result?.data?.jiraWorkItemHierarchy?.edges || [];
  return edges
    .map((edge) => edge?.node)
    .filter((node) => node && node.id);
}

export function issueAri(cloudId, issueId) {
  if (!cloudId || !issueId) return null;
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

export async function fetchBlastRadius({ cloudId, issueId, requestGraph }) {
  const ari = issueAri(cloudId, issueId);
  if (!ari) return { status: 'unavailable', reason: 'missing cloud or issue id' };
  const graph = requestGraph || api.asUser().requestTeamworkGraph;
  try {
    let dependents;
    let related;
    try {
      [dependents, related] = await Promise.all([
        runQuery(graph, HIERARCHY_QUERY, ari, DEPENDENT_KINDS),
        runQuery(graph, HIERARCHY_QUERY, ari, CONTEXT_KINDS),
      ]);
    } catch {
      [dependents, related] = await Promise.all([
        runQuery(graph, FALLBACK_QUERY, ari, DEPENDENT_KINDS),
        runQuery(graph, FALLBACK_QUERY, ari, CONTEXT_KINDS),
      ]);
    }
    const seen = new Set();
    const dedupe = (items) => items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    return {
      status: 'ok',
      dependents: dedupe(dependents).map(normalizeItem),
      related: dedupe(related).map(normalizeItem),
    };
  } catch (err) {
    return { status: 'unavailable', reason: String(err.message || err).slice(0, 200) };
  }
}

function normalizeItem(item) {
  return {
    id: item.id,
    key: item.key || null,
    summary: item.summary || item.title || null,
    status: item.status?.name || null,
  };
}
