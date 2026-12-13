(() => {
  // static-src/mock-bridge.js
  var scenario = new URLSearchParams(location.search).get("scenario") || "stale";
  var snapshots = {
    stale: {
      snapshot: {
        values: { scope: ["checkout-release"], status: "High", eta: "2026-12-20T00:00:00Z" },
        capturedAt: "2026-12-12T21:06:14.399Z",
        source: "workflow-post-function"
      },
      current: { scope: ["checkout-release", "payments"], status: "Highest", eta: "2026-12-21T00:00:00Z" },
      outcome: {
        status: "needs_review",
        staleFields: ["scope", "status", "eta"],
        review: {
          fields: [
            { field: "scope", result: "stale" },
            { field: "status", result: "stale" },
            { field: "eta", result: "stale" }
          ]
        }
      },
      blastRadius: {
        status: "ok",
        dependents: [
          { id: "ari:cloud:jira:c:issue/101", key: "SDG-11", summary: "Update payment retry logic for new checkout flow", status: "To Do" },
          { id: "ari:cloud:jira:c:issue/102", key: "SDG-12", summary: "Notify customers of maintenance window", status: "In Progress" }
        ],
        related: [
          { id: "ari:cloud:jira:c:issue/100", key: "SDG-5", summary: "Q1 checkout reliability epic", status: "In Progress" }
        ]
      }
    },
    aligned: {
      snapshot: {
        values: { scope: ["checkout-release"], status: "High", eta: "2026-12-20T00:00:00Z" },
        capturedAt: "2026-12-12T21:06:14.399Z",
        source: "workflow-post-function"
      },
      current: { scope: ["checkout-release"], status: "High", eta: "2026-12-20T00:00:00Z" },
      outcome: {
        status: "aligned",
        staleFields: [],
        review: {
          fields: [
            { field: "scope", result: "current" },
            { field: "status", result: "current" },
            { field: "eta", result: "current" }
          ]
        }
      },
      blastRadius: {
        status: "ok",
        dependents: [
          { id: "ari:cloud:jira:c:issue/101", key: "SDG-11", summary: "Update payment retry logic", status: "To Do" }
        ],
        related: []
      }
    },
    empty: {
      snapshot: null,
      current: { scope: ["checkout-release"], status: "High", eta: null },
      outcome: null,
      blastRadius: { status: "ok", dependents: [], related: [] }
    }
  };
  async function invoke(fnKey) {
    if (fnKey === "getReview") return snapshots[scenario] || snapshots.stale;
    if (fnKey === "snapshotNow") return snapshots[scenario] || snapshots.stale;
    throw new Error("unknown fn " + fnKey);
  }
  var view = {
    getContext: async () => ({ cloudId: "mock-cloud-id" })
  };

  // static-src/app.js
  var FIELD_LABELS = { scope: "Scope", status: "Status", eta: "ETA" };
  var FIELD_ORDER = ["scope", "status", "eta"];
  var ICONS = {
    warn: "M12 8v5M12 16.5v.01M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    check: "M20 6 9 17l-5-5",
    shield: "M12 22s8-3.6 8-10V5.4L12 2 4 5.4V12c0 6.4 8 10 8 10Z"
  };
  var latestRequestId = 0;
  var cloudIdPromise = null;
  function getCloudId() {
    if (!cloudIdPromise) {
      cloudIdPromise = view.getContext().then((ctx) => ctx.cloudId || null).catch(() => null);
    }
    return cloudIdPromise;
  }
  function el(id) {
    return document.getElementById(id);
  }
  function fmtEta(iso) {
    if (iso === null || iso === void 0) return null;
    const datePart = iso.slice(0, 10);
    const timePart = iso.slice(11, 16);
    return timePart && timePart !== "00:00" ? `${datePart} ${timePart} UTC` : datePart;
  }
  function valueNode(field, value) {
    const span = document.createElement("span");
    if (field === "scope") {
      if (!value || value.length === 0) {
        span.innerHTML = '<span class="none">none</span>';
        return span;
      }
      for (const item of value) {
        const chip = document.createElement("span");
        chip.className = "scope-chip";
        chip.textContent = item;
        span.append(chip);
      }
      return span;
    }
    if (field === "eta") {
      const fmt = fmtEta(value);
      span.textContent = fmt || "";
      if (!fmt) span.innerHTML = '<span class="none">no ETA</span>';
      return span;
    }
    if (value === null || value === void 0 || value === "") {
      span.innerHTML = '<span class="none">unset</span>';
      return span;
    }
    span.textContent = value;
    return span;
  }
  function setHero(tone, title, sub) {
    const hero = el("hero");
    hero.dataset.tone = tone;
    el("hero-title").textContent = title;
    el("hero-sub").textContent = sub;
    const iconPath = document.getElementById("hero-icon-path");
    iconPath.setAttribute("d", tone === "aligned" ? ICONS.check : tone === "none" ? ICONS.shield : ICONS.warn);
  }
  function renderDiff(snapshot, current, outcome) {
    const rows = el("diff-rows");
    rows.replaceChildren();
    const resultsByField = {};
    for (const f of outcome?.review?.fields || []) resultsByField[f.field] = f.result;
    for (const field of FIELD_ORDER) {
      const result = resultsByField[field] || "current";
      const stale = result === "stale" || result === "conflicting";
      const row = document.createElement("div");
      row.className = "diff-row";
      row.dataset.state = stale ? "stale" : "aligned";
      const label = document.createElement("div");
      label.className = "diff-field";
      label.textContent = FIELD_LABELS[field];
      const approved = document.createElement("div");
      approved.className = "diff-val diff-approved";
      approved.append(valueNode(field, snapshot.values[field]));
      const arrow = document.createElement("div");
      arrow.className = "diff-arrow";
      arrow.innerHTML = stale ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22a06b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
      const currentEl = document.createElement("div");
      currentEl.className = "diff-val diff-current";
      currentEl.append(valueNode(field, current[field]));
      row.append(label, approved, arrow, currentEl);
      rows.append(row);
    }
  }
  function renderImpact(blastRadius, isStale) {
    const card = el("impact-card");
    if (!blastRadius || blastRadius.status !== "ok") {
      card.hidden = true;
      return;
    }
    const dependents = blastRadius.dependents || [];
    const related = blastRadius.related || [];
    if (dependents.length === 0 && related.length === 0) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const summary = el("impact-summary");
    summary.replaceChildren();
    if (dependents.length > 0) {
      const strong = document.createElement("strong");
      strong.textContent = `${dependents.length} work item${dependents.length === 1 ? " is" : "s are"} blocked by this issue`;
      summary.append(strong, document.createTextNode(isStale ? " \u2014 downstream work is proceeding on stale approved facts." : " \u2014 currently consistent with the approved facts."));
    } else {
      summary.textContent = `${related.length} connected work item${related.length === 1 ? "" : "s"}, none blocked by this issue.`;
    }
    const list = el("impact-list");
    list.replaceChildren();
    const renderItem = (item, kind) => {
      const li = document.createElement("li");
      const key = document.createElement("span");
      key.className = "impact-key";
      key.textContent = item.key || item.id.split(":").pop();
      const title = document.createElement("span");
      title.className = "impact-title";
      title.textContent = item.summary || "(summary unavailable)";
      li.append(key, title);
      const statusText = typeof item.status === "string" ? item.status : item.status?.name;
      if (statusText) {
        const status = document.createElement("span");
        status.className = "impact-status";
        status.textContent = statusText;
        li.append(status);
      }
      const kindEl = document.createElement("span");
      kindEl.className = "impact-kind";
      kindEl.textContent = kind;
      li.append(kindEl);
      return li;
    };
    for (const item of dependents) list.append(renderItem(item, "blocked"));
    for (const item of related) list.append(renderItem(item, "linked"));
  }
  async function refresh() {
    const requestId = ++latestRequestId;
    const note = el("status-note");
    const snapshotBtn = el("btn-snapshot");
    snapshotBtn.disabled = true;
    note.textContent = "";
    let payload;
    try {
      const cloudId = await getCloudId();
      payload = await invoke("getReview", { cloudId });
    } catch {
      if (requestId !== latestRequestId) return;
      setHero("none", "Could not load the guard review", "Check the app logs, then retry.");
      el("btn-retry").hidden = false;
      return;
    }
    if (requestId !== latestRequestId) return;
    const { snapshot, current, outcome, blastRadius } = payload;
    const isStale = outcome?.status === "needs_review";
    if (!snapshot) {
      setHero("none", "No approval evidence yet", "This issue has no approved snapshot to compare against.");
      el("comparison-card").hidden = true;
      el("empty-card").hidden = false;
      renderImpact(blastRadius, false);
      snapshotBtn.disabled = false;
      el("btn-retry").hidden = true;
      return;
    }
    el("empty-card").hidden = true;
    el("comparison-card").hidden = false;
    const captured = snapshot.capturedAt ? `Snapshot captured ${snapshot.capturedAt.slice(0, 16).replace("T", " ")} UTC via ${snapshot.source || "unknown source"}.` : "Snapshot capture time unknown.";
    el("captured-meta").textContent = captured;
    renderDiff(snapshot, current, outcome);
    renderImpact(blastRadius, isStale);
    const staleCount = outcome?.staleFields?.length || 0;
    if (isStale) {
      setHero(
        "stale",
        `Stale approval \u2014 ${staleCount} field${staleCount === 1 ? "" : "s"} diverged`,
        "Completion is blocked until the current facts are explicitly re-approved."
      );
    } else {
      setHero("aligned", "Approval evidence is current", "Live fields still match the approved snapshot.");
    }
    snapshotBtn.disabled = false;
    el("btn-retry").hidden = true;
  }
  el("btn-snapshot").addEventListener("click", async () => {
    const btn = el("btn-snapshot");
    const note = el("status-note");
    btn.disabled = true;
    note.textContent = "Capturing current fields as the new approved snapshot\u2026";
    try {
      const cloudId = await getCloudId();
      await invoke("snapshotNow", { cloudId });
      note.textContent = "";
    } catch {
      note.textContent = "Snapshot failed. Check the app logs and retry.";
      btn.disabled = false;
      return;
    }
    refresh();
  });
  el("btn-retry").addEventListener("click", refresh);
  refresh();
})();
