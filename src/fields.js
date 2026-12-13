import { ReviewError } from './review.js';

const DEFAULTS = {
  scopeFieldId: 'components',
  statusFieldId: 'customfield_10031',
  etaFieldId: 'customfield_10032',
};

export function fieldConfig(env = process.env) {
  return {
    scopeFieldId: env.FIELD_SCOPE_ID || DEFAULTS.scopeFieldId,
    statusFieldId: env.FIELD_STATUS_ID || DEFAULTS.statusFieldId,
    etaFieldId: env.FIELD_ETA_ID || DEFAULTS.etaFieldId,
  };
}

export function fieldIds(config = fieldConfig()) {
  return [config.scopeFieldId, config.statusFieldId, config.etaFieldId];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function entryLabel(item) {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const label = item.name ?? item.value;
    if (typeof label === 'string') return label;
  }
  return null;
}

function extractScope(raw) {
  if (raw === null || raw === undefined) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const scope = [];
  for (const item of items) {
    const label = entryLabel(item);
    if (label === null) {
      throw new ReviewError('scope field entries must be strings or labelled options');
    }
    scope.push(label);
  }
  return scope;
}

function extractStatus(raw) {
  if (raw === null || raw === undefined) return null;
  const label = entryLabel(raw);
  if (label === null) {
    throw new ReviewError('status field must be a string or labelled option');
  }
  return label;
}

export function normalizeEta(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new ReviewError('eta field must be a string or null');
  }
  let candidate = raw.trim();
  if (DATE_RE.test(candidate)) candidate = `${candidate}T00:00:00Z`;
  const ms = Date.parse(candidate);
  if (Number.isNaN(ms)) {
    throw new ReviewError(`eta field is not a parseable date: ${raw}`);
  }
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

export function extractFacts(fields, config = fieldConfig()) {
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new ReviewError('issue fields payload missing');
  }
  return {
    scope: extractScope(fields[config.scopeFieldId]),
    status: extractStatus(fields[config.statusFieldId]),
    eta: normalizeEta(fields[config.etaFieldId]),
  };
}
