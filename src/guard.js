import { reviewDraft, ReviewError } from './review.js';

export const SNAPSHOT_PREFIX = 'snapshot#';
export const VERDICT_PREFIX = 'verdict#';
export const ISSUE_PROPERTY_KEY = 'status-draft-guard';

function storageKey(prefix, issueKey) {
  if (typeof issueKey !== 'string' || issueKey.trim() === '') {
    throw new ReviewError('issue key is required');
  }
  return `${prefix}${issueKey}`;
}

export function snapshotKey(issueKey) {
  return storageKey(SNAPSHOT_PREFIX, issueKey);
}

export function verdictKey(issueKey) {
  return storageKey(VERDICT_PREFIX, issueKey);
}

export function buildSnapshot(values, meta = {}) {
  reviewDraft({ approved: values, current: values });
  const snapshot = { values };
  if (meta.capturedAt !== undefined) snapshot.capturedAt = meta.capturedAt;
  if (meta.source !== undefined) snapshot.source = meta.source;
  return snapshot;
}

export function evaluateStaleness(snapshot, currentFacts) {
  if (!snapshot || !snapshot.values) return null;
  const claims = snapshot.values;
  const review = reviewDraft({ approved: claims, current: currentFacts, claims });
  const staleFields = review.fields
    .filter((f) => f.result !== 'current')
    .map((f) => f.field);
  return { status: review.status, staleFields, review };
}

export function verdictChanged(previous, next) {
  if (!previous) return true;
  if (previous.status !== next.status) return true;
  const a = previous.staleFields || [];
  const b = next.staleFields || [];
  return a.length !== b.length || !b.every((f) => a.includes(f));
}
