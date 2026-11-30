// Self-contained, zero-dependency HTML, CSS, and client JS for the local Web UI.
// No external CDN URLs, fonts, or scripts are referenced anywhere in these assets.

export function getWebIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>FaberSEP Memory</title>
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <div id="app" class="shell">
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">FM</span>
          <span class="brand-name">FaberSEP Memory</span>
          <span id="version-pill" class="pill pill-muted"></span>
        </div>
        <nav class="tabs" role="tablist" aria-label="Views">
          <button class="tab" data-view="review" role="tab" aria-selected="false">
            Review <span id="tab-review-count" class="tab-badge">0</span>
          </button>
          <button class="tab" data-view="browse" role="tab" aria-selected="false">
            Browse <span id="tab-browse-count" class="tab-badge">0</span>
          </button>
          <button class="tab" data-view="health" role="tab" aria-selected="false">
            Health <span id="tab-health-dot" class="status-dot"></span>
          </button>
        </nav>
      </div>
      <div class="topbar-right">
        <span id="l0-mini-pill" class="pill pill-muted" title="Compiled L0 token budget"></span>
        <span id="readonly-pill" class="pill pill-warn hidden">Read-only</span>
        <button id="btn-refresh" class="btn btn-ghost" title="Refresh data">Refresh</button>
        <button id="btn-theme" class="btn btn-ghost" title="Toggle light/dark theme">Theme</button>
        <button id="btn-stop" class="btn btn-ghost btn-danger-text" title="Stop local server">Stop</button>
      </div>
    </header>

    <div id="global-banner" class="banner hidden" role="status" aria-live="polite"></div>

    <main class="main">
      <!-- REVIEW VIEW -->
      <section id="view-review" class="view hidden" aria-label="Review Proposals">
        <div class="review-toolbar">
          <div class="review-counts">
            <span class="count-chip chip-approve">Approved: <strong id="count-approve">0</strong></span>
            <span class="count-chip chip-reject">Rejected: <strong id="count-reject">0</strong></span>
            <span class="count-chip chip-skip">Skipped: <strong id="count-skip">0</strong></span>
            <span class="shortcuts-hint">Keys: <kbd>a</kbd> approve · <kbd>r</kbd> reject · <kbd>s</kbd> skip · <kbd>e</kbd> edit · <kbd>j</kbd>/<kbd>k</kbd> move</span>
          </div>
          <div class="review-actions">
            <button id="btn-approve-all" class="btn btn-secondary">Approve all</button>
            <button id="btn-commit-batch" class="btn btn-primary" disabled>Commit Batch</button>
          </div>
        </div>
        <div id="commit-result" class="result-card hidden"></div>
        <div id="proposal-list" class="proposal-list"></div>
      </section>

      <!-- BROWSE VIEW -->
      <section id="view-browse" class="view hidden" aria-label="Browse Active Memories">
        <div class="browse-controls">
          <input id="search-input" class="input search-input" type="search" placeholder="Search active memories (BM25)..." autocomplete="off">
          <select id="filter-scope" class="select" aria-label="Filter by scope">
            <option value="">All scopes</option>
            <option value="team">Team</option>
            <option value="personal">Personal</option>
            <option value="project">Project</option>
          </select>
          <select id="filter-type" class="select" aria-label="Filter by type">
            <option value="">All types</option>
            <option value="rule">Rule</option>
            <option value="decision">Decision</option>
            <option value="lesson">Lesson</option>
            <option value="preference">Preference</option>
            <option value="reference">Reference</option>
          </select>
          <select id="filter-status" class="select" aria-label="Filter by status">
            <option value="active">Active</option>
            <option value="all">All statuses</option>
            <option value="deprecated">Deprecated</option>
            <option value="superseded">Superseded</option>
          </select>
          <select id="filter-l0" class="select" aria-label="Filter by L0 inclusion">
            <option value="">Any L0</option>
            <option value="in">In L0 (line/body)</option>
            <option value="none">Not in L0 (none)</option>
          </select>
        </div>
        <div class="browse-split">
          <div id="memory-list" class="memory-list" role="listbox" aria-label="Memory entries"></div>
          <article id="memory-detail" class="memory-detail">
            <div class="empty-state">Select a memory entry to inspect its full L2 Markdown and metadata.</div>
          </article>
        </div>
      </section>

      <!-- HEALTH VIEW -->
      <section id="view-health" class="view hidden" aria-label="Health, Doctor and Stats">
        <div id="health-kpis" class="kpi-grid"></div>
        <div class="health-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>Doctor Checks</h2>
              <span id="doctor-overall" class="pill"></span>
            </div>
            <div id="doctor-list" class="doctor-list"></div>
          </section>
          <section class="panel">
            <div class="panel-header">
              <h2>Stats Summary (30d)</h2>
              <span id="stats-ledger-pill" class="pill pill-muted"></span>
            </div>
            <div id="stats-body" class="stats-body"></div>
          </section>
        </div>
      </section>
    </main>
  </div>

  <!-- EDIT MODAL -->
  <div id="edit-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="edit-modal-title">
    <div class="modal">
      <div class="modal-header">
        <h2 id="edit-modal-title">Edit Proposal</h2>
        <button id="btn-edit-close" class="btn btn-ghost" aria-label="Close">Close</button>
      </div>
      <form id="edit-form" class="modal-body">
        <div id="edit-hygiene-error" class="alert alert-danger hidden"></div>
        <label class="field">
          <span>Summary</span>
          <input id="edit-summary" class="input" type="text" required>
        </label>
        <div class="field-row">
          <label class="field">
            <span>Type</span>
            <select id="edit-type" class="select">
              <option value="rule">rule</option>
              <option value="decision">decision</option>
              <option value="lesson">lesson</option>
              <option value="preference">preference</option>
              <option value="reference">reference</option>
            </select>
          </label>
          <label class="field">
            <span>L0 Mode</span>
            <select id="edit-l0" class="select">
              <option value="line">line</option>
              <option value="body">body</option>
              <option value="none">none</option>
            </select>
          </label>
          <label class="field">
            <span>Tags (comma-separated)</span>
            <input id="edit-tags" class="input" type="text" placeholder="arch, testing">
          </label>
        </div>
        <label class="field">
          <span>Markdown Body</span>
          <textarea id="edit-body" class="textarea" rows="12" required></textarea>
        </label>
        <div class="modal-footer">
          <button type="button" id="btn-edit-cancel" class="btn btn-secondary">Cancel</button>
          <button type="submit" id="btn-edit-save" class="btn btn-primary">Save Changes</button>
        </div>
      </form>
    </div>
  </div>

  <script src="/assets/app.js"></script>
</body>
</html>
`;
}

export function getWebCss(): string {
  return `:root {
  color-scheme: light dark;
  --bg: #f6f7f9;
  --surface: #ffffff;
  --surface-subtle: #f0f2f6;
  --border: #e2e6ee;
  --border-strong: #cbd2df;
  --text: #151922;
  --text-muted: #5a6478;
  --accent: #3b5bdb;
  --accent-hover: #314cc0;
  --accent-soft: #eef2ff;
  --ok: #15803d;
  --ok-soft: #ecfdf3;
  --warn: #b45309;
  --warn-soft: #fffbeb;
  --danger: #b91c1c;
  --danger-soft: #fef2f2;
  --team: #6d28d9;
  --team-soft: #f5f3ff;
  --personal: #0369a1;
  --personal-soft: #f0f9ff;
  --project: #0f766e;
  --project-soft: #f0fdfa;
  --radius: 10px;
  --shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0e1117;
    --surface: #161b24;
    --surface-subtle: #1d2430;
    --border: #273042;
    --border-strong: #39465f;
    --text: #edf1f7;
    --text-muted: #9aa5b8;
    --accent: #6c8cff;
    --accent-hover: #85a0ff;
    --accent-soft: rgba(108, 140, 255, 0.14);
    --ok: #4ade80;
    --ok-soft: rgba(74, 222, 128, 0.12);
    --warn: #fbbf24;
    --warn-soft: rgba(251, 191, 36, 0.12);
    --danger: #f87171;
    --danger-soft: rgba(248, 113, 113, 0.14);
    --team: #c4b5fd;
    --team-soft: rgba(196, 181, 253, 0.14);
    --personal: #7dd3fc;
    --personal-soft: rgba(125, 211, 252, 0.14);
    --project: #5eead4;
    --project-soft: rgba(94, 234, 212, 0.14);
    --shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  }
}

:root[data-theme="dark"] {
  --bg: #0e1117;
  --surface: #161b24;
  --surface-subtle: #1d2430;
  --border: #273042;
  --border-strong: #39465f;
  --text: #edf1f7;
  --text-muted: #9aa5b8;
  --accent: #6c8cff;
  --accent-hover: #85a0ff;
  --accent-soft: rgba(108, 140, 255, 0.14);
  --ok: #4ade80;
  --ok-soft: rgba(74, 222, 128, 0.12);
  --warn: #fbbf24;
  --warn-soft: rgba(251, 191, 36, 0.12);
  --danger: #f87171;
  --danger-soft: rgba(248, 113, 113, 0.14);
  --team: #c4b5fd;
  --team-soft: rgba(196, 181, 253, 0.14);
  --personal: #7dd3fc;
  --personal-soft: rgba(125, 211, 252, 0.14);
  --project: #5eead4;
  --project-soft: rgba(94, 234, 212, 0.14);
  --shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
}

* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: var(--font-sans); font-size: 14px; line-height: 1.5; }
.hidden { display: none !important; }

.shell { min-height: 100vh; display: flex; flex-direction: column; }

.topbar {
  position: sticky; top: 0; z-index: 20;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 20px; background: var(--surface); border-bottom: 1px solid var(--border);
}
.topbar-left, .topbar-right { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: 650; letter-spacing: -0.01em; }
.brand-mark {
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; border-radius: 7px;
  background: var(--accent); color: #fff; font-size: 12px; font-weight: 700;
}
.brand-name { font-size: 15px; }

.tabs { display: flex; gap: 4px; background: var(--surface-subtle); padding: 3px; border-radius: 9px; }
.tab {
  border: 0; background: transparent; color: var(--text-muted); font: inherit; font-weight: 550;
  padding: 5px 12px; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
}
.tab:hover { color: var(--text); }
.tab.active { background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
.tab-badge {
  font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px;
  background: var(--surface-subtle); color: var(--text-muted);
}
.tab.active .tab-badge { background: var(--accent-soft); color: var(--accent); }
.status-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--text-muted); display: inline-block; }
.status-dot.pass { background: var(--ok); }
.status-dot.warn { background: var(--warn); }
.status-dot.fail { background: var(--danger); }

.pill {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
}
.pill-muted { background: var(--surface-subtle); color: var(--text-muted); }
.pill-ok { background: var(--ok-soft); color: var(--ok); }
.pill-warn { background: var(--warn-soft); color: var(--warn); }
.pill-danger { background: var(--danger-soft); color: var(--danger); }
.pill-team { background: var(--team-soft); color: var(--team); }
.pill-personal { background: var(--personal-soft); color: var(--personal); }
.pill-project { background: var(--project-soft); color: var(--project); }

.btn {
  border: 1px solid transparent; border-radius: 8px; padding: 6px 12px;
  font: inherit; font-weight: 550; cursor: pointer; transition: background 0.12s, border-color 0.12s, opacity 0.12s;
}
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: var(--accent); color: #fff; }
.btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
.btn-secondary { background: var(--surface); border-color: var(--border-strong); color: var(--text); }
.btn-secondary:hover:not(:disabled) { background: var(--surface-subtle); }
.btn-ghost { background: transparent; color: var(--text-muted); }
.btn-ghost:hover:not(:disabled) { background: var(--surface-subtle); color: var(--text); }
.btn-danger-text { color: var(--danger); }
.btn-ok { background: var(--ok-soft); color: var(--ok); border-color: transparent; }
.btn-ok.selected { background: var(--ok); color: #fff; }
.btn-reject { background: var(--danger-soft); color: var(--danger); border-color: transparent; }
.btn-reject.selected { background: var(--danger); color: #fff; }
.btn-skip { background: var(--warn-soft); color: var(--warn); border-color: transparent; }
.btn-skip.selected { background: var(--warn); color: #fff; }

.banner {
  margin: 12px 20px 0; padding: 10px 14px; border-radius: var(--radius);
  border: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; gap: 12px;
}
.banner.warn { background: var(--warn-soft); border-color: var(--warn); color: var(--warn); }
.banner.danger { background: var(--danger-soft); border-color: var(--danger); color: var(--danger); }
.banner.ok { background: var(--ok-soft); border-color: var(--ok); color: var(--ok); }

.main { flex: 1; max-width: 1220px; width: 100%; margin: 0 auto; padding: 18px 20px 40px; }

.review-toolbar {
  position: sticky; top: 58px; z-index: 10;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow);
}
.review-counts, .review-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.count-chip { font-size: 12.5px; padding: 3px 9px; border-radius: 7px; }
.chip-approve { background: var(--ok-soft); color: var(--ok); }
.chip-reject { background: var(--danger-soft); color: var(--danger); }
.chip-skip { background: var(--warn-soft); color: var(--warn); }
.shortcuts-hint { font-size: 12px; color: var(--text-muted); margin-left: 6px; }
kbd {
  font-family: var(--font-mono); font-size: 11px; padding: 1px 5px;
  border: 1px solid var(--border-strong); border-radius: 4px; background: var(--surface-subtle);
}

.result-card {
  margin-bottom: 16px; padding: 14px 16px; border-radius: var(--radius);
  background: var(--surface); border: 1px solid var(--border);
}
.result-card.ok { border-color: var(--ok); }
.result-card.danger { border-color: var(--danger); }
.result-lines { margin: 6px 0 0; padding-left: 18px; }
.result-note { font-size: 12.5px; color: var(--text-muted); margin-top: 8px; }

.proposal-list { display: flex; flex-direction: column; gap: 14px; }
.proposal-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 16px; box-shadow: var(--shadow); transition: border-color 0.12s;
}
.proposal-card.focused { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.proposal-card.decision-approve { border-left: 4px solid var(--ok); }
.proposal-card.decision-reject { border-left: 4px solid var(--danger); }
.proposal-card.decision-skip { border-left: 4px solid var(--border-strong); }
.proposal-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
.proposal-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mono-id { font-family: var(--font-mono); font-size: 13px; font-weight: 650; }
.proposal-summary { margin: 8px 0 10px; font-size: 15px; font-weight: 600; }
.proposal-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

.compare-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
@media (max-width: 820px) { .compare-grid { grid-template-columns: 1fr; } }
.compare-box {
  background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px;
}
.compare-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); margin-bottom: 6px; }

.md-body {
  background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px;
  padding: 12px 14px; font-size: 13.5px; overflow-x: auto;
}
.md-body h1, .md-body h2, .md-body h3 { margin: 0.6em 0 0.3em; font-size: 14.5px; }
.md-body p { margin: 0.4em 0; }
.md-body ul { margin: 0.4em 0; padding-left: 20px; }
.md-body pre {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  padding: 8px 10px; overflow-x: auto; font-family: var(--font-mono); font-size: 12px;
}
.md-body code { font-family: var(--font-mono); font-size: 12.5px; background: var(--surface); padding: 1px 4px; border-radius: 4px; }
.md-body pre code { background: transparent; padding: 0; }

.alert { padding: 9px 12px; border-radius: 8px; font-size: 13px; margin: 8px 0; }
.alert-warn { background: var(--warn-soft); color: var(--warn); }
.alert-danger { background: var(--danger-soft); color: var(--danger); }

.browse-controls { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.input, .select, .textarea {
  background: var(--surface); color: var(--text); border: 1px solid var(--border-strong);
  border-radius: 8px; padding: 7px 10px; font: inherit;
}
.search-input { flex: 1; min-width: 220px; }
.textarea { width: 100%; font-family: var(--font-mono); font-size: 13px; resize: vertical; }

.browse-split { display: grid; grid-template-columns: minmax(280px, 380px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 860px) { .browse-split { grid-template-columns: 1fr; } }
.memory-list {
  display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 200px); overflow-y: auto; padding-right: 2px;
}
.memory-item {
  text-align: left; width: 100%; background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--radius); padding: 11px 12px; cursor: pointer; font: inherit; color: var(--text);
}
.memory-item:hover { border-color: var(--border-strong); }
.memory-item.active { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.memory-item-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; }
.memory-item-summary { font-size: 13px; color: var(--text-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.memory-detail {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 18px; min-height: 320px; box-shadow: var(--shadow);
}
.meta-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px;
  margin: 12px 0 14px; padding: 10px 12px; background: var(--surface-subtle); border-radius: 8px;
}
.meta-kv { display: flex; flex-direction: column; font-size: 12px; }
.meta-k { color: var(--text-muted); font-weight: 600; }
.meta-v { font-family: var(--font-mono); }

.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 14px 16px; box-shadow: var(--shadow);
}
.kpi-label { font-size: 12px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.03em; }
.kpi-value { font-size: 22px; font-weight: 700; margin: 4px 0; }
.kpi-sub { font-size: 12.5px; color: var(--text-muted); }
.progress-track { height: 7px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; margin: 8px 0 6px; }
.progress-bar { height: 100%; border-radius: 999px; background: var(--ok); }
.progress-bar.warn { background: var(--warn); }
.progress-bar.danger { background: var(--danger); }

.health-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; }
@media (max-width: 900px) { .health-grid { grid-template-columns: 1fr; } }
.panel {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 16px; box-shadow: var(--shadow);
}
.panel-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.panel-header h2 { margin: 0; font-size: 15px; }
.doctor-list { display: flex; flex-direction: column; gap: 10px; }
.doctor-row { padding: 10px 12px; border-radius: 8px; background: var(--surface-subtle); border: 1px solid var(--border); }
.doctor-row-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 600; }
.doctor-details { margin: 6px 0 0; padding-left: 16px; font-size: 12.5px; color: var(--text-muted); }
.doctor-hint { margin-top: 6px; font-size: 12px; font-family: var(--font-mono); color: var(--accent); }

.stats-body { display: flex; flex-direction: column; gap: 10px; }
.stat-row { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.stat-row:last-child { border-bottom: 0; }
.stat-k { color: var(--text-muted); }
.stat-v { font-family: var(--font-mono); font-weight: 600; }

.empty-state {
  text-align: center; padding: 40px 20px; color: var(--text-muted);
  background: var(--surface); border: 1px dashed var(--border-strong); border-radius: var(--radius);
}
.empty-state h3 { margin: 0 0 6px; color: var(--text); font-size: 16px; }

.modal-backdrop {
  position: fixed; inset: 0; z-index: 50; background: rgba(10, 14, 22, 0.55);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.modal {
  width: 100%; max-width: 720px; max-height: 92vh; overflow-y: auto;
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
}
.modal-header, .modal-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 14px 18px; border-bottom: 1px solid var(--border);
}
.modal-footer { border-bottom: 0; border-top: 1px solid var(--border); justify-content: flex-end; }
.modal-header h2 { margin: 0; font-size: 16px; }
.modal-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--text-muted); }
.field-row { display: grid; grid-template-columns: 1fr 1fr 2fr; gap: 10px; }
@media (max-width: 640px) { .field-row { grid-template-columns: 1fr; } }
`;
}

export function getWebClientJs(): string {
  return `(function () {
  'use strict';

  const state = {
    view: 'review',
    readOnly: false,
    readOnlyReason: '',
    proposals: [],
    awaitingCommit: [],
    decisions: new Map(),
    focusedIndex: 0,
    editingProposalId: null,
    memories: [],
    selectedMemoryKey: null,
    health: null,
    searchTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderMarkdown(md) {
    const lines = String(md || '').split('\\n');
    let html = '';
    let inCode = false;
    let inList = false;

    const closeList = () => {
      if (inList) { html += '</ul>'; inList = false; }
    };

    const inline = (text) => {
      let s = escapeHtml(text);
      s = s.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
      s = s.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      return s;
    };

    for (const line of lines) {
      if (line.trim().startsWith('\`\`\`')) {
        closeList();
        if (!inCode) { html += '<pre><code>'; inCode = true; }
        else { html += '</code></pre>'; inCode = false; }
        continue;
      }
      if (inCode) {
        html += escapeHtml(line) + '\\n';
        continue;
      }
      const h = line.match(/^(#{1,3})\\s+(.*)$/);
      if (h) {
        closeList();
        const level = h[1].length;
        html += '<h' + level + '>' + inline(h[2]) + '</h' + level + '>';
        continue;
      }
      const li = line.match(/^\\s*[-*]\\s+(.*)$/);
      if (li) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += '<li>' + inline(li[1]) + '</li>';
        continue;
      }
      if (line.trim() === '') {
        closeList();
        continue;
      }
      closeList();
      html += '<p>' + inline(line) + '</p>';
    }
    closeList();
    if (inCode) html += '</code></pre>';
    return html || '<p class="kpi-sub">(empty)</p>';
  }

  async function apiGet(path) {
    const res = await fetch(path, { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Request failed: ' + res.status));
    return data;
  }

  async function apiPost(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Faber-Request': '1',
      },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || ('Request failed: ' + res.status));
      err.data = data;
      throw err;
    }
    return data;
  }

  function showBanner(kind, text) {
    const el = $('global-banner');
    if (!text) { el.className = 'banner hidden'; el.textContent = ''; return; }
    el.className = 'banner ' + kind;
    el.textContent = text;
  }

  function setView(view) {
    state.view = view;
    document.querySelectorAll('.tab').forEach((btn) => {
      const active = btn.dataset.view === view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['review', 'browse', 'health'].forEach((v) => {
      $('view-' + v).classList.toggle('hidden', v !== view);
    });
    if (view === 'browse' && state.memories.length === 0) {
      loadMemories();
    }
  }

  function scopePill(scope) {
    const cls = scope === 'team' ? 'pill-team' : scope === 'project' ? 'pill-project' : 'pill-personal';
    return '<span class="pill ' + cls + '">' + escapeHtml(scope) + '</span>';
  }

  function updateReviewCounts() {
    let approved = 0, rejected = 0, skipped = 0;
    for (const p of state.proposals) {
      const d = state.decisions.get(p.id) || 'skip';
      if (d === 'approve') approved++;
      else if (d === 'reject') rejected++;
      else skipped++;
    }
    $('count-approve').textContent = String(approved);
    $('count-reject').textContent = String(rejected);
    $('count-skip').textContent = String(skipped);
    $('btn-commit-batch').disabled = state.readOnly || (approved === 0 && rejected === 0);
    $('btn-approve-all').disabled = state.readOnly || state.proposals.length === 0;
  }

  function renderProposals() {
    $('tab-review-count').textContent = String(state.proposals.length);
    updateReviewCounts();

    const container = $('proposal-list');
    if (state.proposals.length === 0) {
      const awaiting = state.awaitingCommit.length > 0
        ? '<p class="kpi-sub">' + state.awaitingCommit.length + ' project proposal(s) are awaiting Git commit in your project repo.</p>'
        : '';
      container.innerHTML =
        '<div class="empty-state">' +
          '<h3>All caught up</h3>' +
          '<p>No pending proposals in pre-memory.</p>' +
          awaiting +
          '<button id="btn-empty-browse" class="btn btn-secondary">Browse active memories</button>' +
        '</div>';
      const btn = $('btn-empty-browse');
      if (btn) btn.addEventListener('click', () => setView('browse'));
      return;
    }

    container.innerHTML = state.proposals.map((p, idx) => {
      const decision = state.decisions.get(p.id) || 'skip';
      const focused = idx === state.focusedIndex ? ' focused' : '';
      const disabledAttr = state.readOnly ? ' disabled' : '';
      const tagsHtml = (p.tags || []).map((t) => '<span class="pill pill-muted">#' + escapeHtml(t) + '</span>').join('');
      const reasonHtml = p.forceNew && p.reason
        ? '<div class="alert alert-warn"><strong>force_new reason:</strong> ' + escapeHtml(p.reason) + '</div>'
        : '';
      const errHtml = p.error
        ? '<div class="alert alert-danger"><strong>Previous error:</strong> ' + escapeHtml(p.error) + '</div>'
        : '';

      let bodyHtml;
      if (p.currentEntry) {
        bodyHtml =
          '<div class="compare-grid">' +
            '<div class="compare-box">' +
              '<div class="compare-label">Current Committed (' + escapeHtml(p.currentEntry.id) + ')</div>' +
              '<div class="proposal-summary">' + escapeHtml(p.currentEntry.summary) + '</div>' +
              '<div class="md-body">' + renderMarkdown(p.currentEntry.body) + '</div>' +
            '</div>' +
            '<div class="compare-box">' +
              '<div class="compare-label">Proposed (' + escapeHtml(p.action) + ')</div>' +
              '<div class="proposal-summary">' + escapeHtml(p.summary) + '</div>' +
              '<div class="md-body">' + renderMarkdown(p.body) + '</div>' +
            '</div>' +
          '</div>';
      } else {
        bodyHtml = '<div class="md-body">' + renderMarkdown(p.body) + '</div>';
      }

      return (
        '<article class="proposal-card decision-' + decision + focused + '" data-id="' + escapeHtml(p.id) + '" data-index="' + idx + '">' +
          '<div class="proposal-head">' +
            '<div class="proposal-meta">' +
              '<span class="mono-id">' + escapeHtml(p.entryId) + '</span>' +
              scopePill(p.scope) +
              '<span class="pill pill-muted">' + escapeHtml(p.type) + '</span>' +
              '<span class="pill pill-muted">' + escapeHtml(p.action) + (p.targetId ? ' -> ' + escapeHtml(p.targetId) : '') + '</span>' +
              '<span class="pill pill-muted">l0: ' + escapeHtml(p.l0 || 'line') + '</span>' +
              tagsHtml +
            '</div>' +
            '<div class="proposal-actions">' +
              '<button class="btn btn-ok' + (decision === 'approve' ? ' selected' : '') + '" data-act="approve"' + disabledAttr + '>Approve</button>' +
              '<button class="btn btn-secondary" data-act="edit"' + disabledAttr + '>Edit</button>' +
              '<button class="btn btn-reject' + (decision === 'reject' ? ' selected' : '') + '" data-act="reject"' + disabledAttr + '>Reject</button>' +
              '<button class="btn btn-skip' + (decision === 'skip' ? ' selected' : '') + '" data-act="skip"' + disabledAttr + '>Skip</button>' +
            '</div>' +
          '</div>' +
          '<div class="proposal-summary">' + escapeHtml(p.summary) + '</div>' +
          reasonHtml +
          errHtml +
          bodyHtml +
        '</article>'
      );
    }).join('');

    container.querySelectorAll('.proposal-card').forEach((card) => {
      const id = card.dataset.id;
      const idx = Number(card.dataset.index);
      card.addEventListener('click', (ev) => {
        state.focusedIndex = idx;
        const btn = ev.target.closest('button[data-act]');
        if (!btn) { renderProposals(); return; }
        const act = btn.dataset.act;
        if (act === 'edit') {
          openEditModal(id);
        } else {
          state.decisions.set(id, act);
          renderProposals();
        }
      });
    });
  }

  function openEditModal(id) {
    if (state.readOnly) return;
    const p = state.proposals.find((x) => x.id === id);
    if (!p) return;
    state.editingProposalId = id;
    $('edit-summary').value = p.summary || '';
    $('edit-type').value = p.type || 'rule';
    $('edit-l0').value = p.l0 || 'line';
    $('edit-tags').value = (p.tags || []).join(', ');
    $('edit-body').value = p.body || '';
    $('edit-hygiene-error').classList.add('hidden');
    $('edit-hygiene-error').textContent = '';
    $('edit-modal').classList.remove('hidden');
    $('edit-summary').focus();
  }

  function closeEditModal() {
    state.editingProposalId = null;
    $('edit-modal').classList.add('hidden');
  }

  async function saveEditForm(ev) {
    ev.preventDefault();
    if (!state.editingProposalId) return;
    const errEl = $('edit-hygiene-error');
    errEl.classList.add('hidden');
    try {
      const tags = $('edit-tags').value.split(',').map((t) => t.trim()).filter(Boolean);
      const res = await apiPost('/api/proposals/' + encodeURIComponent(state.editingProposalId) + '/edit', {
        summary: $('edit-summary').value.trim(),
        type: $('edit-type').value,
        l0: $('edit-l0').value,
        tags,
        body: $('edit-body').value,
      });
      const idx = state.proposals.findIndex((x) => x.id === state.editingProposalId);
      if (idx !== -1 && res.proposal) {
        state.proposals[idx] = { ...state.proposals[idx], ...res.proposal };
      }
      closeEditModal();
      renderProposals();
      showBanner('ok', 'Proposal updated in pre-memory.');
    } catch (err) {
      const findings = err.data && Array.isArray(err.data.findings) ? err.data.findings : [];
      if (findings.length > 0) {
        errEl.innerHTML = '<strong>Blocked by hygiene check:</strong><ul>' +
          findings.map((f) => '<li>Line ' + escapeHtml(f.line) + ' (' + escapeHtml(f.category) + '): ' + escapeHtml(f.message) + '</li>').join('') +
          '</ul>';
      } else {
        errEl.textContent = err.message;
      }
      errEl.classList.remove('hidden');
    }
  }

  async function commitBatch() {
    if (state.readOnly) return;
    const decisionsObj = {};
    for (const p of state.proposals) {
      decisionsObj[p.id] = state.decisions.get(p.id) || 'skip';
    }
    $('btn-commit-batch').disabled = true;
    try {
      const res = await apiPost('/api/review/commit', { decisions: decisionsObj });
      renderCommitResult(res);
      await loadAll();
    } catch (err) {
      showBanner('danger', err.message);
      updateReviewCounts();
    }
  }

  function renderCommitResult(res) {
    const el = $('commit-result');
    el.className = 'result-card ' + (res.ok ? 'ok' : 'danger');
    const lines = []
      .concat(res.messages || [])
      .concat((res.errors || []).map((e) => 'Error: ' + e));
    const pushBtn = !state.readOnly && res.aheadInfo && res.aheadInfo.hasRemote && res.aheadInfo.ahead > 0
      ? '<div style="margin-top:10px;"><button id="btn-push-after-commit" class="btn btn-primary">Push ' + escapeHtml(res.aheadInfo.ahead) + ' commit(s) to origin</button></div>'
      : '';
    el.innerHTML =
      '<strong>Batch result:</strong> ' +
      escapeHtml(res.approvedCount || 0) + ' approved, ' +
      escapeHtml(res.rejectedCount || 0) + ' rejected, ' +
      escapeHtml(res.skippedCount || 0) + ' skipped.' +
      (lines.length ? '<ul class="result-lines">' + lines.map((l) => '<li>' + escapeHtml(l) + '</li>').join('') + '</ul>' : '') +
      (res.pushResult ? '<div class="result-note">' + escapeHtml(res.pushResult.message) + '</div>' : '') +
      (res.cacheGuidance ? '<div class="result-note">' + escapeHtml(res.cacheGuidance) + '</div>' : '') +
      pushBtn;
    const btn = $('btn-push-after-commit');
    if (btn) btn.addEventListener('click', triggerPush);
  }

  async function triggerPush() {
    if (state.readOnly) return;
    try {
      const res = await apiPost('/api/remote/push', {});
      showBanner(res.ok ? 'ok' : 'danger', res.message || (res.ok ? 'Pushed to origin.' : 'Push failed.'));
      await loadHealth();
    } catch (err) {
      showBanner('danger', err.message);
    }
  }

  async function loadProposals() {
    const data = await apiGet('/api/proposals');
    state.proposals = data.proposals || [];
    state.awaitingCommit = data.awaitingCommit || [];
    const validIds = new Set(state.proposals.map((p) => p.id));
    for (const key of [...state.decisions.keys()]) {
      if (!validIds.has(key)) state.decisions.delete(key);
    }
    if (state.focusedIndex >= state.proposals.length) state.focusedIndex = 0;
    renderProposals();
  }

  async function loadMemories() {
    const q = $('search-input').value.trim();
    const scope = $('filter-scope').value;
    const type = $('filter-type').value;
    const status = $('filter-status').value;
    const l0 = $('filter-l0').value;

    const params = new URLSearchParams();
    if (scope) params.set('scope', scope);
    if (type) params.set('type', type);
    if (status) params.set('status', status);
    if (l0) params.set('l0', l0);

    let data;
    if (q) {
      params.set('q', q);
      data = await apiGet('/api/memories/search?' + params.toString());
    } else {
      data = await apiGet('/api/memories?' + params.toString());
    }
    state.memories = data.entries || [];
    $('tab-browse-count').textContent = String(state.memories.length);
    renderMemoryList();
  }

  function renderMemoryList() {
    const list = $('memory-list');
    if (state.memories.length === 0) {
      list.innerHTML = '<div class="empty-state">No matching committed memories.</div>';
      return;
    }
    list.innerHTML = state.memories.map((m) => {
      const key = m.scope + ':' + m.id;
      const active = state.selectedMemoryKey === key ? ' active' : '';
      return (
        '<button class="memory-item' + active + '" data-scope="' + escapeHtml(m.scope) + '" data-id="' + escapeHtml(m.id) + '">' +
          '<div class="memory-item-head">' +
            '<span class="mono-id">' + escapeHtml(m.id) + '</span>' +
            scopePill(m.scope) +
          '</div>' +
          '<div class="memory-item-summary">' + escapeHtml(m.summary) + '</div>' +
        '</button>'
      );
    }).join('');

    list.querySelectorAll('.memory-item').forEach((btn) => {
      btn.addEventListener('click', () => loadMemoryDetail(btn.dataset.scope, btn.dataset.id));
    });
  }

  async function loadMemoryDetail(scope, id) {
    state.selectedMemoryKey = scope + ':' + id;
    renderMemoryList();
    const detail = $('memory-detail');
    try {
      const data = await apiGet('/api/memories/' + encodeURIComponent(scope) + '/' + encodeURIComponent(id));
      const e = data.entry;
      const shadowHtml = e.shadowed
        ? '<div class="alert alert-warn">' + escapeHtml(e.shadowWarning || 'Shadowed by global entry.') + '</div>'
        : '';
      const linksHtml = (e.links || []).length > 0
        ? '<div style="margin-top:12px;"><strong>Links:</strong> ' + e.links.map((l) => '<span class="pill pill-muted">' + escapeHtml(l) + '</span>').join(' ') + '</div>'
        : '';
      detail.innerHTML =
        '<div class="proposal-head">' +
          '<div class="proposal-meta">' +
            '<span class="mono-id">' + escapeHtml(e.id) + '</span>' +
            scopePill(e.scope) +
            '<span class="pill pill-muted">' + escapeHtml(e.type) + '</span>' +
            '<span class="pill pill-muted">' + escapeHtml(e.status) + '</span>' +
            '<span class="pill pill-muted">l0: ' + escapeHtml(e.l0) + '</span>' +
          '</div>' +
          '<span class="pill pill-muted">Read-only (committed HEAD)</span>' +
        '</div>' +
        '<div class="proposal-summary">' + escapeHtml(e.summary) + '</div>' +
        shadowHtml +
        '<div class="meta-grid">' +
          '<div class="meta-kv"><span class="meta-k">File</span><span class="meta-v">' + escapeHtml(e.filePath) + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Tags</span><span class="meta-v">' + escapeHtml((e.tags || []).join(', ') || '-') + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Last verified</span><span class="meta-v">' + escapeHtml(e.last_verified || '-') + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Superseded by</span><span class="meta-v">' + escapeHtml(e.superseded_by || '-') + '</span></div>' +
        '</div>' +
        '<div class="md-body">' + renderMarkdown(e.body) + '</div>' +
        linksHtml;
    } catch (err) {
      detail.innerHTML = '<div class="alert alert-danger">' + escapeHtml(err.message) + '</div>';
    }
  }

  async function loadHealth() {
    const data = await apiGet('/api/health');
    state.health = data;
    state.readOnly = Boolean(data.readOnly);
    state.readOnlyReason = data.readOnlyReason || '';

    $('version-pill').textContent = 'v' + (data.version || '');
    $('readonly-pill').classList.toggle('hidden', !state.readOnly);

    const st = data.status || {};
    const l0Pct = st.tokenBudget > 0 ? Math.min(100, Math.round((st.l0Tokens / st.tokenBudget) * 100)) : 0;
    $('l0-mini-pill').textContent = 'L0: ' + (st.l0Tokens || 0) + ' / ' + (st.tokenBudget || 1500) + ' tok';

    const doc = data.doctor || { overall: 'PASS', checks: [] };
    const dot = $('tab-health-dot');
    dot.className = 'status-dot ' + String(doc.overall || 'PASS').toLowerCase();

    const overallPill = $('doctor-overall');
    overallPill.textContent = doc.overall || 'PASS';
    overallPill.className = 'pill ' + (doc.overall === 'FAIL' ? 'pill-danger' : doc.overall === 'WARN' ? 'pill-warn' : 'pill-ok');

    const barCls = l0Pct > 95 ? 'danger' : l0Pct >= 80 ? 'warn' : '';
    const counts = st.counts || { team: 0, personal: 0, project: 0, total: 0 };
    const ahead = st.aheadInfo || { hasRemote: false, ahead: 0 };
    const remoteHtml = ahead.hasRemote
      ? (ahead.ahead > 0
          ? '<div class="kpi-value">' + ahead.ahead + ' ahead</div><div class="kpi-sub">' + escapeHtml(st.unpushedReminder || 'Unpushed local commits') + '</div>' +
            (!state.readOnly ? '<button id="btn-health-push" class="btn btn-primary" style="margin-top:8px;">Push now</button>' : '')
          : '<div class="kpi-value">In sync</div><div class="kpi-sub">Personal remote up to date</div>')
      : '<div class="kpi-value">Local only</div><div class="kpi-sub">No personal remote linked</div>';

    $('health-kpis').innerHTML =
      '<div class="kpi-card">' +
        '<div class="kpi-label">L0 Token Budget</div>' +
        '<div class="kpi-value">' + escapeHtml(st.l0Tokens || 0) + ' / ' + escapeHtml(st.tokenBudget || 1500) + '</div>' +
        '<div class="progress-track"><div class="progress-bar ' + barCls + '" style="width:' + l0Pct + '%"></div></div>' +
        '<div class="kpi-sub">' + l0Pct + '% of configured budget</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">Active Memories</div>' +
        '<div class="kpi-value">' + escapeHtml(counts.total) + '</div>' +
        '<div class="kpi-sub">Team: ' + counts.team + ' · Personal: ' + counts.personal + ' · Project: ' + counts.project + '</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">Pre-Memory Queue</div>' +
        '<div class="kpi-value">' + escapeHtml(st.pendingProposals || 0) + '</div>' +
        '<div class="kpi-sub">Awaiting project commit: ' + escapeHtml(st.awaitingCommit || 0) + '</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">Personal Remote</div>' +
        remoteHtml +
      '</div>';

    const pushBtn = $('btn-health-push');
    if (pushBtn) pushBtn.addEventListener('click', triggerPush);

    $('doctor-list').innerHTML = (doc.checks || []).map((chk) => {
      const cls = chk.status === 'FAIL' ? 'pill-danger' : chk.status === 'WARN' ? 'pill-warn' : 'pill-ok';
      const details = (chk.details || []).length
        ? '<ul class="doctor-details">' + chk.details.map((d) => '<li>' + escapeHtml(d) + '</li>').join('') + '</ul>'
        : '';
      const hint = chk.hint ? '<div class="doctor-hint">Hint: ' + escapeHtml(chk.hint) + '</div>' : '';
      return (
        '<div class="doctor-row">' +
          '<div class="doctor-row-head"><span>' + escapeHtml(chk.name) + '</span><span class="pill ' + cls + '">' + escapeHtml(chk.status) + '</span></div>' +
          details + hint +
        '</div>'
      );
    }).join('');

    const stats = data.stats;
    if (!stats || !stats.configured) {
      $('stats-ledger-pill').textContent = 'Not configured';
      $('stats-body').innerHTML = '<div class="empty-state">Run <code>faber-memory setup</code> to initialize roots.</div>';
    } else {
      $('stats-ledger-pill').textContent = stats.ledger && stats.ledger.exists
        ? (stats.ledger.windowEvents + ' events')
        : 'No ledger yet';
      const corpus = stats.corpus || {};
      const ret = stats.retrieval || {};
      const stab = stats.l0Stability || {};
      const funnel = stats.funnel || {};
      const rows = [
        ['Corpus vs L0 reduction', (corpus.reductionPct ?? 0) + '% (' + (corpus.corpusTokens ?? 0) + ' -> ' + (corpus.l0Tokens ?? 0) + ' tok)'],
        ['MCP 3-tool schema', (stats.mcpSchema ? stats.mcpSchema.tokens : 0) + ' tokens'],
        ['L0 changes (last 7d)', String(stab.changesLast7Days ?? 0) + (stab.churnWarning ? ' (churn warning)' : '')],
        ['Searches (30d)', String((ret.nonEmptySearches || 0) + (ret.emptySearches || 0))],
        ['Get / search ratio', ret.getPerSearchRatio != null ? String(ret.getPerSearchRatio) : '-'],
        ['Zero-result rate', ret.zeroResultRatePct != null ? (ret.zeroResultRatePct + '%') : '-'],
        ['BM25 median latency', ret.medianLatencyMs != null ? (ret.medianLatencyMs + ' ms') : '-'],
        ['Proposals approved / rejected', String(funnel.approved || 0) + ' / ' + String(funnel.rejected || 0)],
      ];
      $('stats-body').innerHTML = rows.map(([k, v]) =>
        '<div class="stat-row"><span class="stat-k">' + escapeHtml(k) + '</span><span class="stat-v">' + escapeHtml(v) + '</span></div>'
      ).join('');
    }
    renderProposals();
  }

  async function loadAll() {
    await Promise.all([loadHealth(), loadProposals(), loadMemories()]);
  }

  function setupEvents() {
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    });
    $('btn-refresh').addEventListener('click', () => {
      showBanner('', '');
      loadAll().catch((e) => showBanner('danger', e.message));
    });
    $('btn-theme').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
    });
    $('btn-stop').addEventListener('click', async () => {
      try {
        await apiPost('/api/server/stop', {});
        showBanner('warn', 'Local server stopped. You can close this tab.');
      } catch (err) {
        showBanner('danger', err.message);
      }
    });
    $('btn-approve-all').addEventListener('click', () => {
      if (state.readOnly) return;
      for (const p of state.proposals) state.decisions.set(p.id, 'approve');
      renderProposals();
    });
    $('btn-commit-batch').addEventListener('click', commitBatch);
    $('btn-edit-close').addEventListener('click', closeEditModal);
    $('btn-edit-cancel').addEventListener('click', closeEditModal);
    $('edit-form').addEventListener('submit', saveEditForm);

    const triggerSearch = () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        loadMemories().catch((e) => showBanner('danger', e.message));
      }, 150);
    };
    $('search-input').addEventListener('input', triggerSearch);
    ['filter-scope', 'filter-type', 'filter-status', 'filter-l0'].forEach((id) => {
      $(id).addEventListener('change', () => loadMemories().catch((e) => showBanner('danger', e.message)));
    });

    document.addEventListener('keydown', (ev) => {
      if (state.view !== 'review' || state.proposals.length === 0) return;
      if (!$('edit-modal').classList.contains('hidden')) {
        if (ev.key === 'Escape') closeEditModal();
        return;
      }
      const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const current = state.proposals[state.focusedIndex];
      if (!current) return;
      if (ev.key === 'j' || ev.key === 'ArrowDown') {
        state.focusedIndex = Math.min(state.proposals.length - 1, state.focusedIndex + 1);
        renderProposals();
      } else if (ev.key === 'k' || ev.key === 'ArrowUp') {
        state.focusedIndex = Math.max(0, state.focusedIndex - 1);
        renderProposals();
      } else if (!state.readOnly && ev.key === 'a') {
        state.decisions.set(current.id, 'approve');
        renderProposals();
      } else if (!state.readOnly && ev.key === 'r') {
        state.decisions.set(current.id, 'reject');
        renderProposals();
      } else if (!state.readOnly && ev.key === 's') {
        state.decisions.set(current.id, 'skip');
        renderProposals();
      } else if (!state.readOnly && ev.key === 'e') {
        ev.preventDefault();
        openEditModal(current.id);
      }
    });
  }

  async function init() {
    setupEvents();
    try {
      await loadAll();
      const preferred = (state.health && state.health.initialView) || 'auto';
      if (preferred === 'review' || preferred === 'browse' || preferred === 'health') {
        setView(preferred);
      } else {
        setView(state.proposals.length > 0 ? 'review' : 'browse');
      }
    } catch (err) {
      showBanner('danger', err.message);
    }
  }

  init();
})();
`;
}
