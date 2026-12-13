import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const FIELDS = ['scope', 'status', 'eta'];
const ETA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const MAX_SCOPE_ITEM = 100;
const MAX_STATUS_LENGTH = 100;

export class ReviewError extends Error {}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validateScope(scope, label) {
  if (!Array.isArray(scope)) {
    throw new ReviewError(`${label}.scope must be an array`);
  }
  const seen = new Set();
  for (const item of scope) {
    if (typeof item !== 'string') {
      throw new ReviewError(`${label}.scope entries must be strings`);
    }
    const trimmed = item.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_SCOPE_ITEM || trimmed !== item) {
      throw new ReviewError(`${label}.scope entries must be nonempty, trimmed, <= ${MAX_SCOPE_ITEM} chars`);
    }
    if (seen.has(item)) {
      throw new ReviewError(`${label}.scope entries must be distinct`);
    }
    seen.add(item);
  }
}

function validateEta(eta, label) {
  if (eta === null) return;
  if (typeof eta !== 'string' || !ETA_RE.test(eta)) {
    throw new ReviewError(`${label}.eta must be null or YYYY-MM-DDTHH:MM:SSZ`);
  }
  const ms = Date.parse(eta);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== eta) {
    throw new ReviewError(`${label}.eta is not a real calendar instant`);
  }
}

function validateStatus(status, label) {
  if (status === null) return;
  if (typeof status !== 'string' || status.trim().length === 0 || status !== status.trim() || status.length > MAX_STATUS_LENGTH) {
    throw new ReviewError(`${label}.status must be null or a nonempty trimmed string <= ${MAX_STATUS_LENGTH} chars`);
  }
}

function validateState(value, label) {
  if (!isPlainObject(value)) {
    throw new ReviewError(`${label} must be an object`);
  }
  const keys = Object.keys(value);
  if (keys.length !== FIELDS.length || !FIELDS.every((k) => keys.includes(k))) {
    throw new ReviewError(`${label} must have exactly keys: ${FIELDS.join(', ')}`);
  }
  validateScope(value.scope, label);
  validateStatus(value.status, label);
  validateEta(value.eta, label);
}

function validateClaims(claims) {
  if (claims === undefined) return {};
  if (!isPlainObject(claims)) {
    throw new ReviewError('claims must be an object when present');
  }
  for (const key of Object.keys(claims)) {
    if (!FIELDS.includes(key)) {
      throw new ReviewError(`claims has unexpected key: ${key}`);
    }
    if (claims[key] === undefined) {
      throw new ReviewError(`claims.${key} is present but undefined`);
    }
  }
  if (Object.hasOwn(claims, 'scope')) validateScope(claims.scope, 'claims');
  if (Object.hasOwn(claims, 'status')) validateStatus(claims.status, 'claims');
  if (Object.hasOwn(claims, 'eta')) validateEta(claims.eta, 'claims');
  return claims;
}

function scopeEqual(a, b) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

function fieldEqual(field, a, b) {
  if (field === 'scope') return scopeEqual(a, b);
  return a === b;
}

export function reviewDraft(input) {
  if (!isPlainObject(input)) {
    throw new ReviewError('input must be an object');
  }
  const keys = Object.keys(input);
  const allowed = ['approved', 'current', 'claims'];
  if (!keys.includes('approved') || !keys.includes('current') || !keys.every((k) => allowed.includes(k))) {
    throw new ReviewError('input must have keys: approved, current, optional claims');
  }
  const { approved, current } = input;
  validateState(approved, 'approved');
  validateState(current, 'current');
  const claims = validateClaims(input.claims);

  let anyReview = false;
  let anyClaim = false;
  const fields = FIELDS.map((field) => {
    const entry = { field, result: 'no_claim', approved: approved[field], current: current[field] };
    if (Object.hasOwn(claims, field)) {
      anyClaim = true;
      const claim = claims[field];
      entry.claim = claim;
      if (fieldEqual(field, claim, current[field])) {
        entry.result = 'current';
      } else if (fieldEqual(field, claim, approved[field]) && !fieldEqual(field, approved[field], current[field])) {
        entry.result = 'stale';
      } else {
        entry.result = 'conflicting';
      }
      if (entry.result !== 'current') anyReview = true;
    }
    return entry;
  });

  const status = anyReview ? 'needs_review' : anyClaim ? 'aligned' : 'no_claims';
  return { status, fields };
}

export async function main(argv = process.argv) {
  const path = argv[2];
  if (!path) {
    throw new ReviewError('usage: node review.mjs <input.json>');
  }
  const raw = await readFile(path, 'utf8');
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new ReviewError('input file is not valid JSON');
  }
  const result = reviewDraft(input);
  process.stdout.write(JSON.stringify(result) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    const msg = err instanceof ReviewError ? err.message : 'unexpected failure';
    process.stderr.write(`status-draft-guard: ${msg}\n`);
    process.exit(1);
  });
}
