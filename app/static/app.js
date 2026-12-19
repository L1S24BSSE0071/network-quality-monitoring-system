"use strict";

const POLL_INTERVAL_MS = 15000;

const STATUS_LABELS = {
  normal: "Normal",
  warning: "Warning",
  critical: "Critical",
  unknown: "Unknown",
};

let refreshInFlight = false;
let allSummaries = [];
let editingTargetId = null;
let selectedTargetId = null;

function normalizeStatus(status) {
  return Object.prototype.hasOwnProperty.call(STATUS_LABELS, status) ? status : "unknown";
}

function createStatusBadge(status) {
  const key = normalizeStatus(status);
  const badge = document.createElement("span");
  badge.className = `badge badge-${key}`;

  const dot = document.createElement("span");
  dot.className = "status-dot";
  dot.setAttribute("aria-hidden", "true");

  const label = document.createElement("span");
  label.textContent = STATUS_LABELS[key];

  badge.append(dot, label);
  return badge;
}

function updateOverviewCounts(summaries) {
  const counts = { total: summaries.length, normal: 0, warning: 0, critical: 0, unknown: 0 };
  for (const item of summaries) {
    const key = normalizeStatus(item.status);
    counts[key] += 1;
  }
  document.getElementById("count-total").textContent = String(counts.total);
  document.getElementById("count-normal").textContent = String(counts.normal);
  document.getElementById("count-warning").textContent = String(counts.warning);
  document.getElementById("count-critical").textContent = String(counts.critical);
  document.getElementById("count-unknown").textContent = String(counts.unknown);

  const countLabel = document.getElementById("targets-count-label");
  countLabel.textContent = `${counts.total} ${counts.total === 1 ? "target" : "targets"}`;
}

function buildTargetRow(item) {
  const tr = document.createElement("tr");
  tr.dataset.targetId = String(item.target_id);
  tr.dataset.status = normalizeStatus(item.status);

  const statusTd = document.createElement("td");
  statusTd.appendChild(createStatusBadge(item.status));

  const nameTd = document.createElement("td");
  nameTd.className = "target-name";
  nameTd.textContent = item.name;

  const hostTd = document.createElement("td");
  hostTd.className = "target-host";
  const url = String(item.host_or_url || "");
  if (item.check_type === "http" && (url.startsWith("http://") || url.startsWith("https://"))) {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "target-link";
    link.textContent = url;
    hostTd.appendChild(link);
  } else {
    hostTd.textContent = url;
  }

  const typeTd = document.createElement("td");
  const typeBadge = document.createElement("span");
  typeBadge.className = "badge badge-neutral";
  typeBadge.textContent = String(item.check_type || "http").toUpperCase();
  typeTd.appendChild(typeBadge);

  const intervalTd = document.createElement("td");
  intervalTd.textContent = `${item.interval_seconds}s`;

  const thresholdsTd = document.createElement("td");
  thresholdsTd.textContent = `${item.warning_ms} ms / ${item.critical_ms} ms`;

  const scheduleTd = document.createElement("td");
  const scheduleBadge = document.createElement("span");
  scheduleBadge.className = item.enabled ? "badge badge-normal" : "badge badge-neutral";
  scheduleBadge.textContent = item.enabled ? "Enabled" : "Paused";
  scheduleTd.appendChild(scheduleBadge);

  const lastTd = document.createElement("td");
  lastTd.textContent = item.last_checked_at ? new Date(item.last_checked_at).toLocaleString() : "Never";
  const latencyTd = document.createElement("td");
  latencyTd.textContent = item.last_latency_ms == null ? "-" : `${item.last_latency_ms} ms`;
  const uptimeTd = document.createElement("td");
  uptimeTd.textContent = item.uptime_pct == null ? "-" : `${item.uptime_pct}%`;
  const actionsTd = document.createElement("td");
  actionsTd.className = "row-actions";
  for (const [label, action] of [["Check", "check"], ["History", "history"], ["Edit", "edit"], ["Delete", "delete"]]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-small";
    btn.textContent = label;
    btn.dataset.action = action;
    btn.dataset.targetId = String(item.target_id);
    actionsTd.appendChild(btn);
  }
  tr.append(statusTd, nameTd, hostTd, typeTd, intervalTd, thresholdsTd, scheduleTd, lastTd, latencyTd, uptimeTd, actionsTd);
  return tr;
}

function renderTargets(summaries) {
  const loadingBox = document.getElementById("targets-loading");
  const emptyBox = document.getElementById("targets-empty");
  const tableWrap = document.getElementById("targets-table-wrap");
  const tbody = document.getElementById("targets-tbody");

  loadingBox.hidden = true;
  tbody.replaceChildren();

  const filter = document.getElementById("status-filter");
  const wanted = filter ? filter.value : "all";
  const visible = wanted === "all" ? summaries : summaries.filter((s) => normalizeStatus(s.status) === wanted);
  if (visible.length === 0) {
    tableWrap.hidden = true;
    emptyBox.hidden = false;
    emptyBox.querySelector(".state-title").textContent =
      summaries.length === 0 ? "No monitoring targets configured yet" : "No targets with this status";
    return;
  }

  emptyBox.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const item of visible) {
    fragment.appendChild(buildTargetRow(item));
  }
  tbody.appendChild(fragment);
  tableWrap.hidden = false;
}

function setConnectionState(online, errorMessage = "") {
  const pill = document.getElementById("api-status");
  const errorBanner = document.getElementById("api-error");

  if (pill) {
    if (online) {
      pill.className = "connection-pill connection-online";
      pill.textContent = "API Connected";
    } else {
      pill.className = "connection-pill connection-offline";
      pill.textContent = "API Disconnected";
    }
  }

  if (errorBanner) {
    if (online) {
      errorBanner.hidden = true;
      errorBanner.textContent = "";
    } else {
      errorBanner.textContent = errorMessage || "Could not load targets from the API.";
      errorBanner.hidden = false;
    }
  }
}

let pollTimerId = null;

function schedulePoll() {
  if (pollTimerId !== null) {
    clearTimeout(pollTimerId);
  }
  pollTimerId = setTimeout(async () => {
    if (!document.hidden) {
      await loadDashboard();
    }
    schedulePoll();
  }, POLL_INTERVAL_MS);
}

async function loadDashboard() {
  if (refreshInFlight) {
    return;
  }
  refreshInFlight = true;
  const refreshBtn = document.getElementById("refresh-btn");
  document.getElementById("target-form").addEventListener("submit", submitTargetForm);
  document.getElementById("form-cancel").addEventListener("click", resetForm);
  document.getElementById("status-filter").addEventListener("change", () => renderTargets(allSummaries));
  document.getElementById("range-select").addEventListener("change", () => {
    if (selectedTargetId !== null) loadHistory(selectedTargetId);
  });
  document.getElementById("targets-tbody").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-action]");
    if (btn) handleRowAction(btn.dataset.action, Number(btn.dataset.targetId));
  });
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Refreshing...";
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch("/targets/summaries", {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`API returned HTTP ${response.status}`);
    }
    const summaries = await response.json();
    if (!Array.isArray(summaries)) {
      throw new Error("Unexpected response format from /targets/summaries");
    }
    allSummaries = summaries;
    updateOverviewCounts(summaries);
    renderTargets(summaries);
    renderAlertBanner(summaries);
    loadEvents();
    if (selectedTargetId !== null) loadHistory(selectedTargetId);
    setConnectionState(true);
    const updatedEl = document.getElementById("last-updated");
    if (updatedEl) {
      updatedEl.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    }
  } catch (err) {
    const loadingBox = document.getElementById("targets-loading");
    if (loadingBox) {
      loadingBox.hidden = true;
    }
    const message =
      err.name === "AbortError"
        ? "Request timed out after 10 seconds"
        : err.message || "network error";
    setConnectionState(false, `Failed to load targets from the monitoring API (${message}).`);
  } finally {
    clearTimeout(timeoutId);
    refreshInFlight = false;
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Refresh";
    }
  }
}

function renderAlertBanner(summaries) {
  const banner = document.getElementById("alert-banner");
  if (!banner) return;
  const critical = summaries.filter((s) => normalizeStatus(s.status) === "critical");
  const warning = summaries.filter((s) => normalizeStatus(s.status) === "warning");
  if (critical.length === 0 && warning.length === 0) {
    banner.hidden = true;
    banner.textContent = "";
    return;
  }
  const parts = [];
  if (critical.length) parts.push(`Critical: ${critical.map((s) => s.name).join(", ")}`);
  if (warning.length) parts.push(`Warning: ${warning.map((s) => s.name).join(", ")}`);
  banner.className = `alert-banner ${critical.length ? "alert-critical" : "alert-warning"}`;
  banner.textContent = parts.join("  |  ");
  banner.hidden = false;
}

async function apiJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    cache: "no-store",
    ...options,
  });
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (Array.isArray(body.detail)) {
        detail = body.detail.map((d) => `${d.field || d.loc || "input"}: ${d.message || d.msg}`).join("; ");
      } else if (body.detail) {
        detail = String(body.detail);
      }
    } catch (e) { /* keep default */ }
    throw new Error(detail);
  }
  return response.status === 204 ? null : response.json();
}

function showFormError(message) {
  const el = document.getElementById("form-error");
  el.textContent = message || "";
  el.hidden = !message;
}

function resetForm() {
  editingTargetId = null;
  document.getElementById("target-form").reset();
  document.getElementById("form-interval").value = "60";
  document.getElementById("form-warning").value = "500";
  document.getElementById("form-critical").value = "1000";
  document.getElementById("form-enabled").checked = true;
  document.getElementById("target-form-heading").textContent = "Add Target";
  document.getElementById("form-submit").textContent = "Add target";
  document.getElementById("form-cancel").hidden = true;
  showFormError("");
}

async function submitTargetForm(event) {
  event.preventDefault();
  const payload = {
    name: document.getElementById("form-name").value.trim(),
    host_or_url: document.getElementById("form-host").value.trim(),
    check_type: document.getElementById("form-type").value,
    interval_seconds: Number(document.getElementById("form-interval").value),
    warning_ms: Number(document.getElementById("form-warning").value),
    critical_ms: Number(document.getElementById("form-critical").value),
    enabled: document.getElementById("form-enabled").checked,
  };
  if (!payload.name || !payload.host_or_url) {
    showFormError("Name and host / URL are required.");
    return;
  }
  if (payload.warning_ms >= payload.critical_ms) {
    showFormError("Warning threshold must be lower than critical threshold.");
    return;
  }
  try {
    if (editingTargetId === null) {
      await apiJson("/targets", { method: "POST", body: JSON.stringify(payload) });
    } else {
      await apiJson(`/targets/${editingTargetId}`, { method: "PATCH", body: JSON.stringify(payload) });
    }
    resetForm();
    await loadDashboard();
  } catch (err) {
    showFormError(err.message);
  }
}

function startEdit(item) {
  editingTargetId = item.target_id;
  document.getElementById("form-name").value = item.name;
  document.getElementById("form-host").value = item.host_or_url;
  document.getElementById("form-type").value = item.check_type;
  document.getElementById("form-interval").value = item.interval_seconds;
  document.getElementById("form-warning").value = item.warning_ms;
  document.getElementById("form-critical").value = item.critical_ms;
  document.getElementById("form-enabled").checked = Boolean(item.enabled);
  document.getElementById("target-form-heading").textContent = `Edit Target: ${item.name}`;
  document.getElementById("form-submit").textContent = "Save changes";
  document.getElementById("form-cancel").hidden = false;
  document.getElementById("target-form-section").scrollIntoView({ behavior: "smooth" });
}

async function handleRowAction(action, targetId) {
  const item = allSummaries.find((s) => s.target_id === targetId);
  try {
    if (action === "edit" && item) {
      startEdit(item);
    } else if (action === "delete") {
      if (!window.confirm(`Delete target "${item ? item.name : targetId}" and its history?`)) return;
      await apiJson(`/targets/${targetId}`, { method: "DELETE" });
      if (selectedTargetId === targetId) {
        selectedTargetId = null;
        document.getElementById("detail-section").hidden = true;
      }
      await loadDashboard();
    } else if (action === "check") {
      await apiJson(`/targets/${targetId}/check`, { method: "POST" });
      await loadDashboard();
    } else if (action === "history") {
      selectedTargetId = targetId;
      await loadHistory(targetId);
      document.getElementById("detail-section").scrollIntoView({ behavior: "smooth" });
    }
  } catch (err) {
    showFormError(err.message);
  }
}

async function loadEvents() {
  try {
    const events = await apiJson("/events?limit=50");
    const empty = document.getElementById("events-empty");
    const wrap = document.getElementById("events-table-wrap");
    const tbody = document.getElementById("events-tbody");
    tbody.replaceChildren();
    if (!Array.isArray(events) || events.length === 0) {
      empty.hidden = false;
      wrap.hidden = true;
      return;
    }
    const names = new Map(allSummaries.map((s) => [s.target_id, s.name]));
    for (const ev of events) {
      const tr = document.createElement("tr");
      const cells = [
        new Date(ev.occurred_at).toLocaleString(),
        names.get(ev.target_id) || `#${ev.target_id}`,
        ev.severity,
        ev.message,
        ev.latency_ms == null ? "-" : `${ev.latency_ms} ms`,
      ];
      for (const text of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    empty.hidden = true;
    wrap.hidden = false;
  } catch (e) { /* event log is best-effort; main banner covers API errors */ }
}

function drawChart(results, item) {
  const canvas = document.getElementById("latency-chart");
  const empty = document.getElementById("chart-empty");
  const points = results
    .filter((r) => r.latency_ms != null)
    .map((r) => ({ t: new Date(r.checked_at).getTime(), v: r.latency_ms, up: r.is_up }))
    .sort((a, b) => a.t - b.t);
  empty.hidden = points.length > 0;
  canvas.hidden = points.length === 0;
  if (points.length === 0) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 800;
  const height = 220;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const pad = { left: 56, right: 12, top: 12, bottom: 28 };
  const maxV = Math.max(item ? item.critical_ms : 0, ...points.map((p) => p.v)) * 1.1;
  const minT = points[0].t;
  const maxT = Math.max(points[points.length - 1].t, minT + 1000);
  const x = (t) => pad.left + ((t - minT) / (maxT - minT)) * (width - pad.left - pad.right);
  const y = (v) => height - pad.bottom - (v / maxV) * (height - pad.top - pad.bottom);
  ctx.strokeStyle = "#d7dee8";
  ctx.fillStyle = "#5b6b7f";
  ctx.font = "11px system-ui, sans-serif";
  for (let i = 0; i <= 4; i += 1) {
    const v = (maxV / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y(v));
    ctx.lineTo(width - pad.right, y(v));
    ctx.stroke();
    ctx.fillText(`${Math.round(v)} ms`, 4, y(v) + 4);
  }
  ctx.fillText(new Date(minT).toLocaleString(), pad.left, height - 8);
  const endLabel = new Date(maxT).toLocaleString();
  ctx.fillText(endLabel, width - pad.right - ctx.measureText(endLabel).width, height - 8);
  if (item) {
    for (const [value, color, label] of [[item.warning_ms, "#d97706", "warning"], [item.critical_ms, "#dc2626", "critical"]]) {
      ctx.strokeStyle = color;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, y(value));
      ctx.lineTo(width - pad.right, y(value));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillText(label, width - pad.right - 44, y(value) - 4);
      ctx.fillStyle = "#5b6b7f";
    }
  }
  ctx.strokeStyle = "#1f3a5f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(x(p.t), y(p.v));
    else ctx.lineTo(x(p.t), y(p.v));
  });
  ctx.stroke();
  for (const p of points) {
    ctx.fillStyle = p.up ? "#1f3a5f" : "#dc2626";
    ctx.beginPath();
    ctx.arc(x(p.t), y(p.v), 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

async function loadHistory(targetId) {
  const item = allSummaries.find((s) => s.target_id === targetId);
  const hours = document.getElementById("range-select").value;
  document.getElementById("detail-section").hidden = false;
  document.getElementById("detail-heading").textContent =
    `Latency History${item ? `: ${item.name}` : ""}`;
  document.getElementById("detail-subtitle").textContent = item
    ? `${item.host_or_url} - warning ${item.warning_ms} ms, critical ${item.critical_ms} ms`
    : "";
  try {
    const results = await apiJson(`/targets/${targetId}/results?limit=1000&hours=${hours}`);
    drawChart(Array.isArray(results) ? results : [], item);
  } catch (err) {
    drawChart([], item);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const refreshBtn = document.getElementById("refresh-btn");
  document.getElementById("target-form").addEventListener("submit", submitTargetForm);
  document.getElementById("form-cancel").addEventListener("click", resetForm);
  document.getElementById("status-filter").addEventListener("change", () => renderTargets(allSummaries));
  document.getElementById("range-select").addEventListener("change", () => {
    if (selectedTargetId !== null) loadHistory(selectedTargetId);
  });
  document.getElementById("targets-tbody").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-action]");
    if (btn) handleRowAction(btn.dataset.action, Number(btn.dataset.targetId));
  });
  if (refreshBtn) {
    refreshBtn.addEventListener("click", async () => {
      await loadDashboard();
      schedulePoll();
    });
  }

  loadDashboard().then(() => {
    schedulePoll();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      loadDashboard().then(() => {
        schedulePoll();
      });
    }
  });

  window.addEventListener("online", () => {
    loadDashboard().then(() => {
      schedulePoll();
    });
  });

  window.addEventListener("offline", () => {
    setConnectionState(false, "Browser is offline (no network connection).");
  });
});
