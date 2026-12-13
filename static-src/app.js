import { invoke } from '@forge/bridge';

const FIELD_LABELS = { scope: 'Affected services', status: 'Status', eta: 'ETA' };
const RESULT_LABELS = {
  current: 'matches approved snapshot',
  stale: 'stale — diverged since approval',
  conflicting: 'conflicting — matches neither',
  no_claim: 'no claim',
};

let latestRequestId = 0;

function fmtEta(iso) {
  if (iso === null || iso === undefined) return 'No ETA';
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function renderFacts(el, state) {
  const rows = [
    ['scope', state.scope],
    ['status', state.status],
    ['eta', fmtEta(state.eta)],
  ];
  el.replaceChildren(...rows.map(([field, value]) => {
    const row = document.createElement('div');
    row.className = 'fact';
    row.dataset.field = field;
    const label = document.createElement('dt');
    label.textContent = FIELD_LABELS[field];
    const content = document.createElement('dd');
    if (field === 'scope') {
      if (value.length === 0) content.textContent = 'None';
      for (const service of value) {
        const item = document.createElement('span');
        item.className = 'scope-item';
        item.textContent = service;
        content.append(item);
      }
    } else {
      content.textContent = value === null ? 'Unset' : value;
    }
    row.append(label, content);
    return row;
  }));
}

async function refresh() {
  const requestId = ++latestRequestId;
  const note = document.getElementById('status-note');
  const payloadBtn = document.getElementById('btn-snapshot');
  let payload;
  try {
    payload = await invoke('getReview');
  } catch {
    if (requestId !== latestRequestId) return;
    note.textContent = 'Couldn’t load the guard review. Check the app logs and retry.';
    document.getElementById('btn-retry').hidden = false;
    return;
  }
  if (requestId !== latestRequestId) return;

  const { snapshot, current, outcome } = payload;

  const approvedEl = document.getElementById('approved-facts');
  const currentEl = document.getElementById('current-facts');
  renderFacts(currentEl, current);

  const results = document.getElementById('results');
  const verdict = document.getElementById('verdict');
  const approvedCol = document.getElementById('approved-col');

  if (!snapshot) {
    approvedCol.hidden = true;
    results.replaceChildren();
    document.getElementById('verdict-count').textContent = '–';
    document.getElementById('verdict-label').textContent = 'no approval snapshot';
    verdict.dataset.tone = 'clean';
    note.textContent =
      'No approval snapshot yet. Run the approval transition or use “Mark current fields approved”.';
    payloadBtn.disabled = false;
    document.getElementById('btn-retry').hidden = true;
    return;
  }

  approvedCol.hidden = false;
  renderFacts(approvedEl, snapshot.values);
  document.getElementById('approved-meta').textContent =
    `Captured ${snapshot.capturedAt ? snapshot.capturedAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'unknown time'} via ${snapshot.source || 'unknown'}.`;

  results.replaceChildren(...outcome.review.fields.map((f) => {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.dataset.result = f.result;
    chip.dataset.field = f.field;
    const field = document.createElement('span');
    field.className = 'chip-field';
    field.textContent = f.field;
    const label = document.createElement('span');
    label.textContent = RESULT_LABELS[f.result];
    chip.append(field, label);
    return chip;
  }));

  const attention = outcome.staleFields.length;
  document.getElementById('verdict-count').textContent = String(attention);
  document.getElementById('verdict-label').textContent =
    attention === 0 ? 'fields aligned' : 'stale field' + (attention === 1 ? '' : 's');
  verdict.dataset.tone = attention > 0 ? 'attention' : 'clean';

  note.textContent =
    outcome.status === 'needs_review'
      ? `${attention} approved field${attention === 1 ? ' has' : 's have'} diverged. Approval should be re-visited.`
      : 'Issue still matches the approved snapshot.';

  payloadBtn.disabled = false;
  document.getElementById('btn-retry').hidden = true;
}

document.getElementById('btn-snapshot').addEventListener('click', async () => {
  const btn = document.getElementById('btn-snapshot');
  const note = document.getElementById('status-note');
  btn.disabled = true;
  note.textContent = 'Capturing current fields as the new approved snapshot…';
  try {
    await invoke('snapshotNow');
  } catch {
    note.textContent = 'Snapshot failed. Check the app logs and retry.';
    btn.disabled = false;
    return;
  }
  refresh();
});

document.getElementById('btn-retry').addEventListener('click', refresh);

refresh();
