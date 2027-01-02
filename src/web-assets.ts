// Self-contained, zero-dependency HTML, CSS, and client JS for the local Web UI.
// No external CDN URLs, fonts, or scripts are referenced anywhere in these assets.

export function getWebFaviconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="#1a7f37"/>
  <circle cx="32" cy="19" r="7.5" fill="none" stroke="#ffffff" stroke-width="4.5"/>
  <line x1="32" y1="26.5" x2="32" y2="38.5" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round"/>
  <circle cx="32" cy="45" r="7.5" fill="#ffffff"/>
</svg>
`;
}

export function getWebIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>FaberSEP Memory</title>
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <div id="app" class="shell">
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" focusable="false">
              <circle cx="12" cy="6.5" r="3" fill="none" stroke="currentColor" stroke-width="2.2"/>
              <line x1="12" y1="9.5" x2="12" y2="14.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
              <circle cx="12" cy="17.5" r="3" fill="currentColor"/>
            </svg>
          </span>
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
          <button class="tab" data-view="spaces" role="tab" aria-selected="false">
            Spaces <span id="tab-spaces-count" class="tab-badge">0</span>
          </button>
          <button class="tab" data-view="health" role="tab" aria-selected="false">
            Health <span id="tab-health-dot" class="status-dot"></span>
          </button>
          <button class="tab" data-view="tree" role="tab" aria-selected="false">
            Tree
          </button>
          <button class="tab" data-view="settings" role="tab" aria-selected="false">
            Settings
          </button>
        </nav>
      </div>
      <div class="topbar-right">
        <span id="startup-mini-pill" class="pill pill-muted" title="Tokens loaded automatically at the start of every AI session"></span>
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
            <span class="count-chip chip-approve">Approve: <strong id="count-approve">0</strong></span>
            <select id="review-filter" class="select hidden" aria-label="Show proposals of"></select>
            <span class="shortcuts-hint">Keys: <kbd>a</kbd> approve · <kbd>d</kbd> delete · <kbd>e</kbd> edit · <kbd>j</kbd>/<kbd>k</kbd> move</span>
          </div>
          <div class="review-actions">
            <button id="btn-approve-all" class="btn btn-secondary">Approve all</button>
            <button id="btn-commit-batch" class="btn btn-primary" disabled>Commit Batch</button>
          </div>
        </div>
        <section id="analysis-bar" class="analysis-bar" aria-label="Analysis of pending proposals">
          <div class="analysis-text">
            <strong id="analysis-title">Analyze the queue</strong>
            <span id="analysis-note" class="kpi-sub"></span>
            <ul id="analysis-warnings" class="result-lines kpi-sub hidden"></ul>
          </div>
          <div class="review-actions">
            <button id="btn-analysis-settings" class="btn btn-ghost">Settings</button>
            <button id="btn-analysis-stop" class="btn btn-secondary hidden">Stop</button>
            <button id="btn-analysis-start" class="btn btn-secondary" disabled>Analyze</button>
          </div>
        </section>
        <div id="commit-result" class="result-card hidden"></div>
        <div id="proposal-list" class="proposal-list"></div>
      </section>

      <!-- BROWSE VIEW -->
      <section id="view-browse" class="view hidden" aria-label="Browse Active Memories">
        <div class="browse-controls">
          <input id="search-input" class="input search-input" type="search" placeholder="Search memories..." autocomplete="off">
          <select id="filter-space" class="select" aria-label="Filter by space">
            <option value="">Active here (all spaces)</option>
          </select>
          <select id="filter-type" class="select" aria-label="Filter by category">
            <option value="">All categories</option>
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
        </div>
        <div id="loading-tabs" class="loading-tabs" role="group" aria-label="Filter by how agents get it"></div>
        <p id="loading-hint" class="kpi-sub loading-hint"></p>
        <div class="browse-split">
          <div id="memory-list" class="memory-list" role="listbox" aria-label="Memory entries"></div>
          <article id="memory-detail" class="memory-detail">
            <div class="empty-state">Select a memory entry to inspect, edit, or delete it.</div>
          </article>
        </div>
      </section>

      <!-- SPACES VIEW (11 FR-15) -->
      <section id="view-spaces" class="view hidden" aria-label="Spaces and Projects">
        <p class="kpi-sub">Personal (default) is always on. A space for a team, company or client is on <strong>everywhere</strong> or only in the projects you turn it on for below.</p>
        <div id="spaces-list" class="spaces-grid"></div>
        <div class="health-grid">
          <section class="panel">
            <div class="panel-header"><h2>Projects</h2></div>
            <p class="kpi-sub">Projects this machine has seen. Tick a space to use its rules in that project.</p>
            <div id="projects-list"></div>
          </section>
          <section class="panel">
            <div class="panel-header"><h2>Add a space</h2></div>
            <form id="space-add-form" class="space-form">
              <div id="space-add-error" class="alert alert-danger hidden"></div>
              <label class="field">
                <span>Name</span>
                <input id="space-add-name" class="input" type="text" placeholder="acme" required>
                <span class="field-hint">Lowercase letters, digits and dashes.</span>
              </label>
              <label class="field">
                <span>Folder</span>
                <input id="space-add-folder" class="input" type="text" placeholder="~/.faber/spaces/&lt;name&gt;">
                <span class="field-hint">Leave empty for the default folder.</span>
              </label>
              <label class="field">
                <span>Git remote</span>
                <input id="space-add-remote" class="input" type="text" placeholder="git@github.com:acme/memory.git">
                <span class="field-hint">Leave empty for a space on this machine only. Shared spaces need one.</span>
              </label>
              <label class="field">
                <span>How changes are saved</span>
                <select id="space-add-submit" class="select">
                  <option value="auto">Directly (auto)</option>
                  <option value="pr">As a pull request (pr, needs a remote)</option>
                </select>
              </label>
              <label class="check-row"><input id="space-add-everywhere" type="checkbox"> On everywhere (every project, every chat)</label>
              <div class="modal-footer">
                <button type="submit" id="btn-space-add" class="btn btn-primary">Add space</button>
              </div>
            </form>
          </section>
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

      <!-- TREE VIEW (10 FR-11) -->
      <section id="view-tree" class="view hidden" aria-label="Category Tree Editor">
        <div class="toolbar">
          <div class="toolbar-left">
            <label for="tree-space-select">Space:</label>
            <select id="tree-space-select" class="input"></select>
            <button id="btn-tree-add-cat" class="btn btn-secondary">Add category</button>
            <button id="btn-tree-save" class="btn btn-primary">Save as proposal</button>
          </div>
          <div class="toolbar-right">
            <span id="tree-size-pill" class="pill pill-muted"></span>
          </div>
        </div>
        <p id="tree-responsibility-note" class="kpi-sub"></p>
        <section id="tree-pending-proposal" class="panel hidden" aria-label="Pending tree proposal"></section>
        <div class="health-grid">
          <section class="panel">
            <div class="panel-header"><h2>Categories</h2></div>
            <div id="tree-categories-list"></div>
          </section>
          <section class="panel">
            <div class="panel-header"><h2>Live Index Preview</h2></div>
            <pre id="tree-preview-output" class="code-preview"></pre>
          </section>
        </div>
      </section>

      <!-- SETTINGS VIEW (18 FR-05) -->
      <section id="view-settings" class="view hidden" aria-label="Settings">
        <form id="settings-form" class="space-form">
          <div class="spaces-grid settings-grid">
            <section class="panel" data-job="tree">
              <div class="panel-header"><h2>Category tree</h2></div>
              <p class="kpi-sub">Sorts entries into categories. A small, cheap model is enough.</p>
              <div id="settings-tree" class="space-form"></div>
            </section>
            <section class="panel" data-job="analysis">
              <div class="panel-header"><h2>Analysis of pending proposals</h2></div>
              <p class="kpi-sub">Judges what is worth saving. A mid-range model gives better labels.</p>
              <div id="settings-analysis" class="space-form"></div>
              <label class="field">
                <span>Language of summaries and reasons</span>
                <input id="settings-language" class="input" type="text" list="settings-languages" autocomplete="off">
                <datalist id="settings-languages">
                  <option value="English"></option><option value="Turkish"></option><option value="German"></option>
                  <option value="French"></option><option value="Spanish"></option><option value="Portuguese"></option>
                  <option value="Japanese"></option><option value="Chinese"></option>
                </datalist>
                <span class="field-hint">Saved memories keep their own language.</span>
              </label>
            </section>
          </div>
          <div class="review-actions">
            <button type="submit" id="btn-settings-save" class="btn btn-primary">Save settings</button>
          </div>
        </form>
      </section>
    </main>
  </div>

  <!-- EDIT MODAL (shared for Proposals and Active Memories) -->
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
          <div class="field">
            <div class="field-label-row">
              <label for="edit-type">Category</label>
              <span class="info-tip" tabindex="0" aria-label="Category help">?
                <span class="tip-bubble">
                  <strong>Rule:</strong> Must-follow constraint or convention.<br>
                  <strong>Decision:</strong> Agreed architectural or product choice.<br>
                  <strong>Lesson:</strong> Pitfall learned so it is not repeated.<br>
                  <strong>Preference:</strong> Personal style or workflow choice.<br>
                  <strong>Reference:</strong> Factual pointer or lookup note.
                </span>
              </span>
            </div>
            <select id="edit-type" class="select">
              <option value="rule">Rule</option>
              <option value="decision">Decision</option>
              <option value="lesson">Lesson</option>
              <option value="preference">Preference</option>
              <option value="reference">Reference</option>
            </select>
            <span id="edit-type-hint" class="field-hint"></span>
          </div>
          <div class="field">
            <div class="field-label-row">
              <label for="edit-l0">Session loading</label>
              <span class="info-tip" tabindex="0" aria-label="Session loading help">?
                <span class="tip-bubble">
                  Controls whether AI agents see this memory automatically at the start of every session or only when they search for it.<br><br>
                  <strong>1-line at startup:</strong> Adds one compact line (recommended).<br>
                  <strong>1-line, never left out:</strong> Its line stays when the startup budget is full.<br>
                  <strong>Full note at startup:</strong> Loads the whole note every time.<br>
                  <strong>Search only:</strong> Saved on disk, retrieved on demand.
                </span>
              </span>
            </div>
            <select id="edit-l0" class="select">
              <option value="line">1-line at startup (Recommended)</option>
              <option value="always">1-line at startup, never left out</option>
              <option value="body">Full note at startup</option>
              <option value="none">Search only (on demand)</option>
            </select>
            <span id="edit-l0-hint" class="field-hint"></span>
          </div>
        </div>
        <div class="field-row">
          <label class="field">
            <span>Tags (comma-separated)</span>
            <input id="edit-tags" class="input" type="text" placeholder="arch, testing">
          </label>
          <div id="edit-status-wrap" class="field hidden">
            <div class="field-label-row">
              <label for="edit-status">Status</label>
              <span class="info-tip" tabindex="0" aria-label="Status help">?
                <span class="tip-bubble">
                  <strong>Active:</strong> Used in startup index and search.<br>
                  <strong>Deprecated:</strong> Kept for history, excluded from startup.<br>
                  <strong>Superseded:</strong> Replaced by a newer memory.
                </span>
              </span>
            </div>
            <select id="edit-status" class="select">
              <option value="active">Active</option>
              <option value="deprecated">Deprecated</option>
              <option value="superseded">Superseded</option>
            </select>
          </div>
        </div>
        <div id="edit-space-wrap" class="field hidden">
          <label for="edit-space">Space</label>
          <select id="edit-space" class="select"></select>
          <span class="field-hint">Pick another space to move this memory there.</span>
        </div>
        <label class="field">
          <span>Markdown Body</span>
          <textarea id="edit-body" class="textarea" rows="11" required></textarea>
        </label>
        <div class="modal-footer">
          <button type="button" id="btn-edit-cancel" class="btn btn-secondary">Cancel</button>
          <button type="submit" id="btn-edit-save" class="btn btn-primary">Save Changes</button>
        </div>
      </form>
    </div>
  </div>

  <!-- DELETE CONFIRMATION MODAL -->
  <div id="delete-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
    <div class="modal modal-sm">
      <div class="modal-header">
        <h2 id="delete-modal-title">Delete Memory</h2>
        <button id="btn-delete-close" class="btn btn-ghost" aria-label="Close">Close</button>
      </div>
      <div class="modal-body">
        <p id="delete-modal-text" style="margin:0;"></p>
        <p id="delete-modal-note" class="kpi-sub" style="margin:0;">This creates a Git removal commit (recoverable from Git history) and updates the startup index.</p>
      </div>
      <div class="modal-footer">
        <button type="button" id="btn-delete-cancel" class="btn btn-secondary">Cancel</button>
        <button type="button" id="btn-delete-confirm" class="btn btn-reject selected">Delete</button>
      </div>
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
  background: #1a7f37; color: #fff;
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
.pill-direct { background: var(--ok-soft); color: var(--ok); }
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
.btn-reject { background: var(--danger-soft); color: var(--danger); border-color: transparent; }
.btn-reject.selected { background: var(--danger); color: #fff; }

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
.approve-choice { display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px; border: 1px solid var(--border-strong); border-radius: 8px; font-size: 13px; cursor: pointer; }
.approve-choice input { margin: 0; accent-color: var(--ok); }
.approve-choice:has(input:disabled) { cursor: not-allowed; }
.approve-choice.selected { background: var(--ok-soft); color: var(--ok); font-weight: 600; }
.count-chip { font-size: 12.5px; padding: 3px 9px; border-radius: 7px; }
.chip-approve { background: var(--ok-soft); color: var(--ok); }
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

.analysis-bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
}
.analysis-text { display: flex; flex-direction: column; gap: 2px; min-width: 240px; flex: 1; }
.label-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin: 10px 0 0; }
.label-heading h2 { margin: 0; font-size: 15px; }
.label-heading .btn-link { margin-left: auto; }
.group-toggle { padding: 4px 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.btn-link { padding: 2px 4px; border: 0; background: none; color: var(--accent); font: inherit; font-size: 13px; cursor: pointer; }
.btn-link:hover { text-decoration: underline; }
.analysis-reason { margin: 8px 0; color: var(--text-muted); }
.mark-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0; font-size: 12.5px; }
.revised-box { margin-top: 10px; }
.proposal-full { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
.settings-grid { grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); align-items: start; }

.proposal-list { display: flex; flex-direction: column; gap: 14px; }
.proposal-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 16px; box-shadow: var(--shadow); transition: border-color 0.12s;
}
.proposal-card { border-left: 4px solid var(--border-strong); }
.proposal-card.approved { border-left-color: var(--ok); }
.proposal-card.focused:not(.approved) { border-left-color: var(--accent); }
.proposal-card.focused { border-top-color: var(--accent); border-right-color: var(--accent); border-bottom-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.proposal-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
.proposal-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mono-id { font-family: var(--font-mono); font-size: 13px; font-weight: 650; }
.proposal-title { flex: 1 1 320px; min-width: 0; }
.proposal-title .pill { display: inline-block; margin-bottom: 6px; }
.proposal-title h3 { margin: 0 0 4px; font-size: 15px; overflow-wrap: anywhere; }
.proposal-title p { margin: 0; overflow-wrap: anywhere; }
.proposal-decide { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0; }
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
.alert-ok { background: var(--ok-soft); color: var(--ok); }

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
.loading-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.loading-tab { padding: 6px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--surface-subtle); color: var(--text); font: inherit; font-size: 13px; cursor: pointer; }
.loading-tab.active { border-color: currentColor; font-weight: 600; }
.loading-hint { min-height: 1.5em; margin: 0 0 8px; }
.load-full { background: var(--ok-soft); color: var(--ok); }
.load-line { background: var(--accent-soft); color: var(--accent); }
.load-left-out { background: var(--warn-soft); color: var(--warn); }
.load-category, .load-project { background: var(--project-soft); color: var(--project); }
.load-search { background: var(--surface-subtle); color: var(--text-muted); }
.memory-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 6px; }
.memory-item-id { margin-top: 4px; font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.memory-item-summary { font-size: 13.5px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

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
.modal-sm { max-width: 460px; }
.modal-header, .modal-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 14px 18px; border-bottom: 1px solid var(--border);
}
.modal-footer { border-bottom: 0; border-top: 1px solid var(--border); justify-content: flex-end; }
.modal-header h2 { margin: 0; font-size: 16px; }
.modal-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--text-muted); }
.field-label-row { display: flex; align-items: center; gap: 6px; }
.field-hint { font-size: 11.5px; font-weight: 400; color: var(--text-muted); line-height: 1.35; }
.field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 640px) { .field-row { grid-template-columns: 1fr; } }
.spaces-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; margin: 12px 0 16px; }
.space-card { border: 1px solid var(--border); background: var(--surface); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px; }
.space-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 600; }
.space-card-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.space-form { display: flex; flex-direction: column; gap: 10px; }
.check-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.project-row { padding: 8px 0; border-bottom: 1px solid var(--border); }
.project-row:last-child { border-bottom: none; }
.project-id { font-family: var(--font-mono); font-size: 12.5px; word-break: break-all; }
.project-spaces { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 6px; }
.target-space { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-muted); }
.target-space .select { padding: 2px 6px; font-size: 12px; }

.info-tip {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; border-radius: 999px;
  background: var(--surface-subtle); border: 1px solid var(--border-strong);
  color: var(--text-muted); font-size: 10.5px; font-weight: 700; cursor: help;
}
.info-tip:hover, .info-tip:focus { color: var(--accent); border-color: var(--accent); outline: none; }
.tip-bubble {
  display: none; position: absolute; left: 0; top: 22px; z-index: 60;
  width: 270px; padding: 10px 12px; border-radius: 8px;
  background: var(--surface); color: var(--text); border: 1px solid var(--border-strong);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2); font-size: 12px; font-weight: 400; line-height: 1.45;
}
.info-tip:hover .tip-bubble, .info-tip:focus .tip-bubble { display: block; }
`;
}

export function getWebClientJs(): string {
  return `(function () {
  'use strict';

  const TYPE_HINTS = {
    rule: 'A must-follow constraint or convention.',
    decision: 'An agreed architectural or product choice and why.',
    lesson: 'A pitfall learned the hard way so it is not repeated.',
    preference: 'A personal style or workflow choice.',
    reference: 'A factual pointer, link, or lookup note.',
  };

  const LOADING_HINTS = {
    line: 'Adds one short line to every new AI session, while the startup budget has room.',
    always: 'Adds one short line to every new AI session, also when the budget is full. For the most important rules.',
    body: 'Loads the full note into every new AI session. Use sparingly.',
    none: 'Not loaded at startup; agents find it on demand via search.',
  };

  // How an entry reaches a new session, as the server found it in the startup index.
  const LOADS = [
    ['full', 'Full text at startup', 'Every new session starts with the whole text of these.'],
    ['line', 'One line at startup', 'Every new session starts with one line of each; agents fetch the rest when they need it.'],
    ['left-out', 'Does not fit', 'Meant for startup, but the startup budget is full, so agents only find them by search. Set others to Search only to make room.'],
    ['category', 'In a category', 'Agents see the category at startup and open it when they need it.'],
    ['project', 'With its project', 'Agents get these when they work in the project.'],
    ['search', 'Search only', 'Not loaded at startup; agents find them by search.'],
  ];

  function loadPill(m) {
    const load = LOADS.find((l) => l[0] === m.startup);
    return load ? '<span class="pill load-' + load[0] + '" title="' + load[2] + '">' + load[1] + '</span>' : '';
  }

  const state = {
    view: 'review',
    readOnly: false,
    readOnlyReason: '',
    proposals: [],
    awaitingCommit: [],
    approved: new Set(), // ids of the proposals to save with the next Commit Batch
    reviewFilter: '', // key of the place whose proposals are shown; empty for all
    focusedIndex: 0,
    editTarget: null, // { kind: 'proposal', id } | { kind: 'memory', scope, id }
    deleteTarget: null, // { proposals: [id] } | { scope, id }
    memories: [],
    loadFilter: '', // one of LOADS; empty for all
    selectedMemoryKey: null,
    selectedMemoryEntry: null,
    health: null,
    searchTimer: null,
    spaces: [],
    projects: [],
    expanded: new Set(),
    collapsed: new Set(), // label groups the user closed
    analysis: null,
    analysisTimer: null,
    settings: null,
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
    ['review', 'browse', 'spaces', 'health', 'tree', 'settings'].forEach((v) => {
      const el = $('view-' + v);
      if (el) el.classList.toggle('hidden', v !== view);
    });
    if (view === 'browse' && state.memories.length === 0) {
      loadMemories();
    }
    if (view === 'tree') {
      loadTreeView();
    }
    if (view === 'settings') {
      loadSettings().catch((e) => showBanner('danger', e.message));
    }
    if (view === 'spaces') {
      loadSpaces().catch((e) => showBanner('danger', e.message));
    }
  }

  let treeDraft = null;
  let treeSpace = 'personal';

  async function loadTreeView(spaceName) {
    try {
      const qs = spaceName ? '?space=' + encodeURIComponent(spaceName) : '';
      const data = await apiGet('/api/tree' + qs);
      treeSpace = data.space;
      treeDraft = data.tree;
      const sel = $('tree-space-select');
      if (sel) {
        sel.innerHTML = (data.spaces || []).map((s) => '<option value="' + escapeHtml(s) + '"' + (s === treeSpace ? ' selected' : '') + '>' + escapeHtml(s) + '</option>').join('');
        sel.onchange = () => loadTreeView(sel.value);
      }
      const note = $('tree-responsibility-note');
      if (note) note.textContent = data.responsibilityNote || '';
      renderTreePendingProposal(data.pendingProposal);
      renderTreeEditor(data.status?.staleSlugs || []);
      updateTreePreview();
    } catch (err) {
      showBanner('danger', err.message || 'Failed to load category tree.');
    }
  }

  // 12 FR-06: show the pending tree proposal with its warnings (e.g. auto-placed entries) first.
  function renderTreePendingProposal(proposal) {
    const box = $('tree-pending-proposal');
    if (!box) return;
    if (!proposal) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const warnings = proposal.warnings || [];
    box.innerHTML =
      '<div class="panel-header"><h2>Pending tree proposal ' + escapeHtml(proposal.id) + ' (' + escapeHtml(proposal.source) + ')</h2></div>' +
      warnings.map((w) => '<div class="alert alert-warn tree-proposal-warning">Warning: ' + escapeHtml(w) + '</div>').join('') +
      (proposal.diff ? '<pre class="code-preview">' + escapeHtml(proposal.diff) + '</pre>' : '') +
      '<p class="kpi-sub">Approve or reject it from the review queue or with faber-memory approve / reject ' + escapeHtml(proposal.id) + '.</p>';
    box.classList.remove('hidden');
  }

  function renderTreeEditor(staleSlugs) {
    const list = $('tree-categories-list');
    if (!list || !treeDraft) return;
    const staleSet = new Set(staleSlugs || []);
    if (!treeDraft.categories || treeDraft.categories.length === 0) {
      list.innerHTML = '<p class="kpi-sub">No categories yet. Click "Add category" to start a hand-kept tree.</p>';
      return;
    }
    list.innerHTML = treeDraft.categories.map((cat, idx) => {
      const staleBadge = staleSet.has(cat.slug) ? ' <span class="pill pill-warn">stale</span>' : '';
      return '<div class="card" style="margin-bottom:8px;padding:10px">' +
        '<strong>' + escapeHtml(cat.slug) + '</strong>' + staleBadge +
        '<div><input class="input tree-title-input" data-idx="' + idx + '" value="' + escapeHtml(cat.title) + '" placeholder="Title" /></div>' +
        '<div><input class="input tree-desc-input" data-idx="' + idx + '" value="' + escapeHtml(cat.description) + '" placeholder="Description" /></div>' +
        '<div style="margin-top:4px"><label><input type="checkbox" class="tree-open-input" data-idx="' + idx + '"' + (cat.alwaysOpen ? ' checked' : '') + ' /> Always open</label>' +
        ' <button class="btn btn-ghost tree-del-btn" data-idx="' + idx + '">Delete</button></div>' +
      '</div>';
    }).join('');
    list.querySelectorAll('.tree-title-input').forEach((inp) => {
      inp.addEventListener('input', () => { treeDraft.categories[Number(inp.dataset.idx)].title = inp.value; updateTreePreview(); });
    });
    list.querySelectorAll('.tree-desc-input').forEach((inp) => {
      inp.addEventListener('input', () => { treeDraft.categories[Number(inp.dataset.idx)].description = inp.value; updateTreePreview(); });
    });
    list.querySelectorAll('.tree-open-input').forEach((inp) => {
      inp.addEventListener('change', () => { treeDraft.categories[Number(inp.dataset.idx)].alwaysOpen = inp.checked; updateTreePreview(); });
    });
    list.querySelectorAll('.tree-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => { treeDraft.categories.splice(Number(btn.dataset.idx), 1); renderTreeEditor(staleSlugs); updateTreePreview(); });
    });
    const addBtn = $('btn-tree-add-cat');
    if (addBtn) {
      addBtn.onclick = () => {
        const slug = 'category-' + (treeDraft.categories.length + 1);
        treeDraft.categories.push({ slug, title: 'New Category', description: 'Describe what belongs here.', members: [], fingerprint: '', origin: 'manual' });
        renderTreeEditor(staleSlugs);
        updateTreePreview();
      };
    }
    const saveBtn = $('btn-tree-save');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        try {
          const res = await apiPost('/api/tree/save', { space: treeSpace, tree: treeDraft });
          showBanner('ok', 'Saved tree proposal ' + res.proposal.id + '.');
        } catch (err) {
          showBanner('danger', err.message || 'Failed to save tree proposal.');
        }
      };
    }
  }

  async function updateTreePreview() {
    if (!treeDraft) return;
    try {
      const res = await apiPost('/api/tree/preview', { space: treeSpace, tree: treeDraft });
      const pill = $('tree-size-pill');
      if (pill) pill.textContent = '~' + res.estimatedTokens + ' / ' + res.treeBudget + ' tokens';
      const pre = $('tree-preview-output');
      if (pre) pre.textContent = res.valid ? (res.text || '(empty)') : ('Errors:\\n' + (res.errors || []).join('\\n'));
    } catch {
      // ignore transient preview error
    }
  }

  function scopePill(scope) {
    const cls = scope === 'team' ? 'pill-team' : scope === 'project' ? 'pill-project' : 'pill-personal';
    return '<span class="pill ' + cls + '">' + escapeHtml(scope) + '</span>';
  }

  function spaceLabel(name) {
    const sp = state.spaces.find((x) => x.name === name);
    return sp ? sp.label : name;
  }

  // 11 FR-15: entries and proposals show their space by its display name.
  function entryPill(m) {
    if (!m || m.scope === 'project' || !m.space) return scopePill(m ? m.scope : '');
    const cls = m.scope === 'personal' ? 'pill-personal' : 'pill-team';
    return '<span class="pill ' + cls + '">' + escapeHtml(spaceLabel(m.space)) + '</span>';
  }

  function spaceQs(space) {
    return space ? '?space=' + encodeURIComponent(space) : '';
  }

  function activationText(s) {
    if (s.isDefault || s.everywhere) return 'On everywhere';
    const n = (s.enabledProjects || []).length;
    if (n === 0) return 'Off: not on in any project yet';
    return 'On in ' + n + ' project' + (n === 1 ? '' : 's');
  }

  function syncText(s) {
    if (s.syncState === 'local') return 'On this machine only';
    if (s.syncState === 'unpushed') return s.ahead + ' change(s) not pushed';
    return 'Up to date';
  }

  async function loadSpaces() {
    const results = await Promise.all([apiGet('/api/spaces'), apiGet('/api/projects')]);
    state.spaces = results[0].spaces || [];
    state.projects = results[1].projects || [];
    $('tab-spaces-count').textContent = String(state.spaces.length);
    fillSpaceFilter();
    renderSpaces();
    renderProjects();
  }

  function fillSpaceFilter() {
    const sel = $('filter-space');
    const cur = sel.value;
    sel.innerHTML = '<option value="">Active here (all spaces)</option>' +
      state.spaces.map((s) => '<option value="' + escapeHtml(s.name) + '">' + escapeHtml(s.label) + '</option>').join('') +
      '<option value="project">This project (.faber/memory)</option>';
    const values = Array.from(sel.options).map((o) => o.value);
    sel.value = values.includes(cur) ? cur : '';
  }

  function renderSpaces() {
    const box = $('spaces-list');
    const dis = state.readOnly ? ' disabled' : '';
    $('btn-space-add').disabled = state.readOnly;
    box.innerHTML = state.spaces.map((s) => {
      const locked = s.isDefault ? '<span class="pill pill-muted" title="The default space cannot be turned off or removed">default</span>' : '';
      const submit = s.isDefault
        ? '<span class="kpi-sub">Saving: ' + escapeHtml(s.submitMode) + '</span>'
        : '<label class="target-space">Saving <select class="select" data-space-submit="' + escapeHtml(s.name) + '"' + dis + '>' +
            '<option value="auto"' + (s.submitMode === 'auto' ? ' selected' : '') + '>directly (auto)</option>' +
            (s.remote ? '<option value="pr"' + (s.submitMode === 'pr' ? ' selected' : '') + '>as a pull request (pr)</option>' : '') +
          '</select></label>';
      const actions = '<div class="space-card-actions">' +
        '<button class="btn btn-secondary" data-space-show="' + escapeHtml(s.name) + '">Show entries</button>' +
        (s.isDefault ? '' :
          '<button class="btn btn-secondary" data-space-everywhere="' + escapeHtml(s.name) + '" data-on="' + (s.everywhere ? '0' : '1') + '"' + dis + '>' +
            (s.everywhere ? 'Only in chosen projects' : 'Turn on everywhere') + '</button>' +
          '<button class="btn btn-reject" data-space-remove="' + escapeHtml(s.name) + '"' + dis + '>Remove</button>') +
        '</div>';
      return '<article class="space-card">' +
          '<div class="space-card-head"><span>' + escapeHtml(s.label) + '</span>' + locked + '</div>' +
          '<div class="kpi-sub">' + s.activeEntries + ' active entr' + (s.activeEntries === 1 ? 'y' : 'ies') + ' &middot; ' + escapeHtml(activationText(s)) + '</div>' +
          '<div class="kpi-sub">Remote: ' + escapeHtml(s.remote || 'none') + ' &middot; ' + escapeHtml(syncText(s)) + (s.readOnly ? ' &middot; read-only' : '') + '</div>' +
          '<div class="kpi-sub mono-id" title="Folder">' + escapeHtml(s.path) + '</div>' +
          submit +
          actions +
        '</article>';
    }).join('');

    box.querySelectorAll('[data-space-show]').forEach((btn) => {
      btn.addEventListener('click', () => {
        fillSpaceFilter();
        $('filter-space').value = btn.dataset.spaceShow;
        setView('browse');
        loadMemories().catch((e) => showBanner('danger', e.message));
      });
    });
    box.querySelectorAll('[data-space-everywhere]').forEach((btn) => {
      btn.addEventListener('click', () => spaceAction(
        '/api/spaces/' + encodeURIComponent(btn.dataset.spaceEverywhere) + '/set',
        { everywhere: btn.dataset.on === '1' },
        btn.dataset.on === '1' ? 'Space is now on everywhere.' : 'Space is now on only in the projects you choose.',
      ));
    });
    box.querySelectorAll('[data-space-submit]').forEach((sel) => {
      sel.addEventListener('change', () => spaceAction(
        '/api/spaces/' + encodeURIComponent(sel.dataset.spaceSubmit) + '/set',
        { submitMode: sel.value },
        'Saving mode changed.',
      ));
    });
    box.querySelectorAll('[data-space-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.spaceRemove;
        if (!window.confirm('Remove space "' + name + '" from this machine? Its folder and Git history stay.')) return;
        spaceAction('/api/spaces/' + encodeURIComponent(name) + '/remove', {}, 'Space removed from this machine.');
      });
    });
  }

  async function spaceAction(path, body, okText) {
    if (state.readOnly) return;
    try {
      const res = await apiPost(path, body);
      showBanner('ok', okText + (res.messages && res.messages.length ? ' ' + res.messages.join(' ') : ''));
    } catch (err) {
      showBanner('danger', err.message);
    }
    await loadSpaces().catch((e) => showBanner('danger', e.message));
    loadMemories().catch(() => {});
  }

  function renderProjects() {
    const box = $('projects-list');
    const toggleable = state.spaces.filter((s) => !s.isDefault && !s.everywhere);
    if (state.projects.length === 0) {
      box.innerHTML = '<div class="empty-state">No projects yet. A project appears here after you run <code>faber-memory space enable &lt;name&gt;</code> in it or an agent chat starts there.</div>';
      return;
    }
    if (toggleable.length === 0) {
      box.innerHTML = '<div class="empty-state">No space to turn on per project: add a space that is not on everywhere.</div>';
      return;
    }
    const dis = state.readOnly ? ' disabled' : '';
    box.innerHTML = state.projects.map((p) => {
      const folder = (p.lastFolders && p.lastFolders[0]) ? '<div class="kpi-sub">' + escapeHtml(p.lastFolders[0]) + '</div>' : '';
      const checks = toggleable.map((s) =>
        '<label class="check-row"><input type="checkbox" data-project="' + escapeHtml(p.id) + '" data-space="' + escapeHtml(s.name) + '"' +
          ((p.enabledSpaces || []).includes(s.name) ? ' checked' : '') + dis + '> ' + escapeHtml(s.label) + '</label>'
      ).join('');
      return '<div class="project-row"><div class="project-id">' + escapeHtml(p.id) + '</div>' + folder +
        '<div class="project-spaces">' + checks + '</div></div>';
    }).join('');
    box.querySelectorAll('input[data-project]').forEach((cb) => {
      cb.addEventListener('change', () => spaceAction(
        '/api/projects/toggle',
        { projectId: cb.dataset.project, space: cb.dataset.space, enabled: cb.checked },
        cb.checked ? 'Space turned on for this project.' : 'Space turned off for this project.',
      ));
    });
  }

  async function addSpaceFromForm(ev) {
    ev.preventDefault();
    if (state.readOnly) return;
    const errEl = $('space-add-error');
    errEl.classList.add('hidden');
    const name = $('space-add-name').value.trim();
    const body = {
      name,
      folder: $('space-add-folder').value.trim() || undefined,
      remote: $('space-add-remote').value.trim() || undefined,
      submitMode: $('space-add-submit').value,
      everywhere: $('space-add-everywhere').checked,
    };
    try {
      const res = await apiPost('/api/spaces', body);
      $('space-add-form').reset();
      showBanner('ok', 'Space "' + name + '" added.' + (res.messages && res.messages.length ? ' ' + res.messages.join(' ') : ''));
      await loadSpaces();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  }

  async function retargetProposal(id, space) {
    try {
      await apiPost('/api/proposals/' + encodeURIComponent(id) + '/retarget', { space });
      // The marks belong to the place it is saved to.
      await loadProposals();
      showBanner('ok', 'This proposal now goes to ' + spaceLabel(space) + '.');
    } catch (err) {
      showBanner('danger', err.message);
      renderProposals();
    }
  }

  function updateFieldHints() {
    $('edit-type-hint').textContent = TYPE_HINTS[$('edit-type').value] || '';
    $('edit-l0-hint').textContent = LOADING_HINTS[$('edit-l0').value] || '';
  }

  function updateReviewCounts() {
    const chosen = state.proposals.filter((p) => state.approved.has(p.id));
    const hidden = chosen.filter((p) => !inFilter(p)).length;
    $('count-approve').textContent = chosen.length + ' of ' + state.proposals.length +
      (hidden > 0 ? ' (' + hidden + ' hidden by the filter)' : '');
    $('btn-commit-batch').disabled = state.readOnly || chosen.length === 0;
    $('btn-approve-all').disabled = state.readOnly || state.proposals.length === 0;
  }

  // ---------- 18: analysis of the queue ----------

  const LABELS = [
    ['must', 'Must', 'agents go wrong without it'],
    ['worth', 'Worth', 'useful, nothing breaks without it'],
    ['revise', 'Revise', 'keep, but not as written'],
    ['drop', 'Drop', 'duplicate, outdated or of one-time use'],
  ];

  function labelRank(p) {
    const i = LABELS.findIndex((l) => p.analysis && l[0] === p.analysis.label);
    return i === -1 ? LABELS.length : i;
  }

  function hasLabels() {
    return state.proposals.some((p) => p.analysis);
  }

  function marksHtml(p) {
    return (p.checks || []).map((c) => '<div class="alert alert-warn">' + escapeHtml(c.message) + '</div>').join('');
  }

  function analysisHtml(p, disabledAttr) {
    const a = p.analysis;
    if (!a) return '';
    const related = a.related.length
      ? '<div class="mark-row"><span class="kpi-sub">Related:</span>' +
          a.related.map((r) => '<span class="pill pill-muted">' + escapeHtml(r) + '</span>').join('') + '</div>'
      : '';
    const revised = a.revised
      ? '<div class="compare-box revised-box">' +
          '<div class="compare-label">Suggested text</div>' +
          '<div class="proposal-summary">' + escapeHtml(a.revised.summary) + '</div>' +
          (state.expanded.has(p.id) ? '<div class="md-body">' + renderMarkdown(a.revised.body) + '</div>' : '') +
          '<div class="mark-row"><button class="btn btn-secondary" data-act="use-revised"' + disabledAttr + '>Use this version</button>' +
          '<span class="kpi-sub">Changes the pending text only. You still approve it.</span></div>' +
        '</div>'
      : '';
    return '<p class="analysis-reason">' + escapeHtml(a.reason) + '</p>' + related + revised;
  }

  function groupHeadingHtml(p) {
    if (!hasLabels()) return '';
    const rank = labelRank(p);
    const group = state.proposals.filter((x) => inFilter(x) && labelRank(x) === rank);
    if (group[0] !== p) return '';
    const n = group.length;
    const label = LABELS[rank] || ['', 'Not analyzed', 'new or changed since the last analysis'];
    const closed = state.collapsed.has(rank);
    const action = groupAction(rank);
    return '<div class="label-heading">' +
      '<h2><button class="group-toggle" data-group-toggle="' + rank + '" aria-expanded="' + !closed + '">' +
        '<span aria-hidden="true">' + (closed ? '▸' : '▾') + '</span> ' + label[1] + ' (' + n + ')</button></h2>' +
      '<span class="kpi-sub">' + label[2] + '</span>' +
      (action.targets.length && !state.readOnly
        ? '<button class="btn-link" data-group-decide="' + rank + '">' + action.text + '</button>'
        : '') +
    '</div>';
  }

  function isShown(p) {
    return inFilter(p) && (!hasLabels() || !state.collapsed.has(labelRank(p)));
  }

  // Where a proposal would be saved: a space, or the memory of one project.
  function placeOf(p) {
    if (p.scope === 'project') return { key: 'project:' + p.rootUuid, label: 'Project: ' + (p.projectName || 'unknown') };
    return { key: 'space:' + (p.space || ''), label: p.space ? spaceLabel(p.space) : 'No space chosen' };
  }

  function inFilter(p) {
    return !state.reviewFilter || placeOf(p).key === state.reviewFilter;
  }

  // Offered only when the queue holds proposals for more than one place.
  function renderReviewFilter() {
    const places = new Map();
    for (const p of state.proposals) {
      const { key, label } = placeOf(p);
      places.set(key, { label, n: (places.has(key) ? places.get(key).n : 0) + 1 });
    }
    if (!places.has(state.reviewFilter) || places.size < 2) state.reviewFilter = '';
    const option = (key, text) =>
      '<option value="' + escapeHtml(key) + '"' + (key === state.reviewFilter ? ' selected' : '') + '>' + escapeHtml(text) + '</option>';
    $('review-filter').classList.toggle('hidden', places.size < 2);
    $('review-filter').innerHTML = option('', 'All places (' + state.proposals.length + ')') +
      [...places].sort((a, b) => a[1].label.localeCompare(b[1].label))
        .map(([key, place]) => option(key, place.label + ' (' + place.n + ')')).join('');
  }

  function setReviewFilter(key) {
    state.reviewFilter = key;
    focusShown();
    renderProposals();
  }

  // A hidden card never keeps the focus while another one is shown.
  function focusShown() {
    const current = state.proposals[state.focusedIndex];
    if (current && isShown(current)) return;
    const next = state.proposals.findIndex(isShown);
    if (next !== -1) state.focusedIndex = next;
  }

  // One click for a whole group: delete for Drop, approve for the others. Approving leaves out proposals
  // with a warning; deleting, which cannot be undone, leaves out what the user dictated.
  function groupAction(rank) {
    const remove = Boolean(LABELS[rank]) && LABELS[rank][0] === 'drop';
    const group = state.proposals.filter((p) => inFilter(p) && labelRank(p) === rank);
    const targets = group.filter((p) => (remove ? p.source !== 'user' : (p.checks || []).length === 0));
    const done = !remove && targets.length > 0 && targets.every((p) => state.approved.has(p.id));
    return {
      remove, targets, done, left: group.length - targets.length,
      text: remove ? 'Delete all ' + targets.length : done ? 'Undo approve all' : 'Approve all ' + targets.length,
    };
  }

  function decideGroup(rank) {
    if (state.readOnly) return;
    const { remove, targets, done, left } = groupAction(rank);
    if (remove) {
      openProposalDeleteModal(targets.map((p) => p.id), left);
      return;
    }
    for (const p of targets) setApproved(p.id, !done);
    renderProposals();
    if (!done && left > 0) showBanner('warn', left + ' proposal(s) with a warning were left out. Look at them one by one.');
  }

  function toggleGroup(rank) {
    if (!state.collapsed.delete(rank)) state.collapsed.add(rank);
    focusShown();
    renderProposals();
  }

  // Moves the focus to the next shown proposal in a direction; stays when there is none.
  function moveFocus(step) {
    for (let i = state.focusedIndex + step; i >= 0 && i < state.proposals.length; i += step) {
      if (!isShown(state.proposals[i])) continue;
      state.focusedIndex = i;
      return;
    }
  }

  // What a proposal is, in words: its kind and how agents will see it.
  function factsText(p) {
    const target = p.targetId || p.entryId;
    const what = p.action === 'update' ? 'Changes the ' + p.type + ' ' + target
      : p.action === 'supersede' ? 'New ' + p.type + ', replaces ' + target
      : 'New ' + p.type;
    const seen = p.l0 === 'body' ? 'agents see the full text at startup'
      : p.l0 === 'none' ? 'agents find it only by search'
      : 'agents see one line at startup';
    return what + ' · ' + seen;
  }

  function setApproved(id, on) {
    if (on) state.approved.add(id);
    else state.approved.delete(id);
  }

  function renderAnalysisBar() {
    const info = state.analysis;
    if (!info) return;
    const running = info.job.status === 'running';
    const plan = info.plan;
    $('btn-analysis-start').classList.toggle('hidden', running);
    $('btn-analysis-stop').classList.toggle('hidden', !running);
    $('btn-analysis-start').disabled = state.readOnly || !plan || !plan.ready;
    $('btn-analysis-start').textContent = hasLabels() ? 'Analyze again' : 'Analyze';

    let title = 'Analyze the queue';
    let note = '';
    if (running) {
      title = 'Analyzing ' + info.job.total + ' proposals';
      note = info.job.done + ' done. This can take a few minutes; you can go on reviewing.';
    } else {
      if (hasLabels()) {
        title = LABELS.map((l, i) => state.proposals.filter((p) => labelRank(p) === i).length + ' ' + l[1]).join(', ');
      }
      if (plan && plan.ready) {
        note = 'Analyze sends ' + plan.proposals + ' proposals and ' + plan.entries + ' saved entries (about ' +
          plan.estimatedTokens.toLocaleString('en-US') + ' tokens) to ' + plan.client +
          (plan.model ? ', ' + plan.model : '') + (plan.effort ? ', ' + plan.effort + ' effort' : '') + '.';
      } else if (plan) {
        note = plan.problem || '';
      }
      if (info.job.status === 'failed') note = 'The last analysis did not finish: ' + info.job.error + ' ' + note;
    }
    $('analysis-title').textContent = title;
    $('analysis-note').textContent = note;
    const warnings = !running && hasLabels() && info.last ? info.last.warnings : [];
    $('analysis-warnings').classList.toggle('hidden', warnings.length === 0);
    $('analysis-warnings').innerHTML = warnings.map((w) => '<li>' + escapeHtml(w) + '</li>').join('');
  }

  async function loadAnalysis() {
    clearTimeout(state.analysisTimer);
    const wasRunning = state.analysis && state.analysis.job.status === 'running';
    state.analysis = await apiGet('/api/analysis');
    if (state.analysis.job.status === 'running') {
      state.analysisTimer = setTimeout(() => {
        loadAnalysis().catch((e) => showBanner('danger', e.message));
      }, 2000);
    } else if (wasRunning) {
      await loadProposals();
    }
    renderAnalysisBar();
  }

  async function analysisAction(action) {
    try {
      await apiPost('/api/analysis/' + action, {});
    } catch (err) {
      showBanner('danger', err.message);
    }
    await loadAnalysis().catch((e) => showBanner('danger', e.message));
  }

  async function useRevised(id) {
    const p = state.proposals.find((x) => x.id === id);
    if (!p || !p.analysis || !p.analysis.revised || state.readOnly) return;
    try {
      await apiPost('/api/proposals/' + encodeURIComponent(id) + '/edit', p.analysis.revised);
      state.approved.delete(id);
      state.expanded.add(id);
      await loadProposals();
      showBanner('ok', 'The pending text was replaced. Read it below and approve it if it is right.');
    } catch (err) {
      showBanner('danger', err.message);
    }
  }

  // ---------- 18 FR-05: settings ----------

  const OTHER_MODEL = '?other';

  function modelsNote(client) {
    if (client.modelsState === 'loading') return 'Asking ' + client.label + ' for its models…';
    if (client.modelsState === 'live') return 'Models listed by ' + client.label + '.';
    if (client.modelsState === 'failed') return client.label + ' did not list its models; these are the known ones.';
    return client.installed ? 'Known models. ' + client.label + ' has no command that lists them.' : 'Known models.';
  }

  // Each client is asked once per opening of the page; the known models show until it answers.
  async function loadClientModels(name) {
    const client = state.settings.clients.find((c) => c.name === name);
    if (!client || !client.listsModels || client.modelsState) return;
    client.modelsState = 'loading';
    try {
      const res = await apiGet('/api/settings/models?client=' + encodeURIComponent(name));
      client.models = res.models;
      client.modelsState = res.live ? 'live' : 'failed';
    } catch {
      client.modelsState = 'failed';
    }
    for (const job of ['tree', 'analysis']) {
      // A name being typed is not redrawn.
      if (state.settings[job].client === name && !state.settings[job].custom) renderSettingsJob(job);
    }
  }

  // What a job uses: the values on the page, or what no choice stands for.
  function effectiveJob(job) {
    const s = state.settings;
    const cur = s[job];
    if (cur.client) return cur;
    const name = job === 'tree' ? s.autoClient || 'none' : effectiveJob('tree').client;
    const client = s.clients.find((c) => c.name === name);
    return { client: name, model: cur.model || (client ? client.defaults[job] : ''), effort: cur.effort };
  }

  function noChoiceHint(job) {
    const now = effectiveJob(job);
    const client = state.settings.clients.find((c) => c.name === now.client);
    if (client) return 'Now ' + client.label + (now.model ? ', ' + now.model : '') + '.';
    return job === 'tree' ? 'No client is installed yet; the first one you install is used.' : 'The tree uses no model now.';
  }

  function settingsFields(job) {
    const s = state.settings;
    const cur = s[job];
    const client = s.clients.find((c) => c.name === cur.client);
    const models = client ? client.models : [];
    const opt = (value, text, selected) =>
      '<option value="' + escapeHtml(value) + '"' + (selected ? ' selected' : '') + '>' + escapeHtml(text) + '</option>';
    let html = '<label class="field"><span>Client</span><select class="select" data-field="client">' +
      opt('', job === 'tree' ? 'Automatic (first installed)' : 'Same as the category tree', !cur.client) +
      s.clients.map((c) => opt(c.name, c.label + (c.installed ? '' : ' (not installed)'), c.name === cur.client)).join('') +
      opt('none', 'None (no model)', cur.client === 'none') + '</select>' +
      (cur.client ? '' : '<span class="field-hint">' + escapeHtml(noChoiceHint(job)) + '</span>') + '</label>';
    if (client) {
      html += '<label class="field"><span>Model</span>' +
        (cur.custom
          ? '<input class="input" data-field="model" type="text" autocomplete="off" placeholder="Model name" value="' + escapeHtml(cur.model) + '">' +
            '<button type="button" class="btn btn-ghost" data-pick="' + job + '">Pick from the list</button>'
          : '<select class="select" data-field="model">' +
              (cur.model && !models.some((m) => m.id === cur.model) ? opt(cur.model, cur.model + (client.modelsState === 'live' ? ' (not in the list)' : ''), true) : '') +
              models.map((m) => opt(m.id, m.label, m.id === cur.model)).join('') +
              opt(OTHER_MODEL, 'Another model name…', false) + '</select>') +
        '<span class="field-hint">' + escapeHtml(modelsNote(client)) + '</span></label>';
      if (client.supportsEffort) {
        html += '<label class="field"><span>Effort</span><select class="select" data-field="effort">' +
          (job === 'tree' ? opt('', 'Client default', !cur.effort) : '') +
          s.efforts.map((e) => opt(e, e, e === cur.effort)).join('') + '</select>' +
          '<span class="field-hint">Higher effort is slower and uses more of your quota.</span></label>';
      }
    }
    if (effectiveJob(job).client !== 'none') {
      html += '<div class="mark-row"><button type="button" class="btn btn-secondary" data-test="' + job + '">Test</button>' +
        '<span class="kpi-sub" id="test-' + job + '" role="status"></span></div>';
    }
    return html;
  }

  function renderSettingsJob(job) {
    const box = $('settings-' + job);
    box.innerHTML = settingsFields(job);
    box.querySelectorAll('[data-field]').forEach((el) => {
      el.disabled = state.readOnly;
      el.addEventListener('change', () => {
        const cur = state.settings[job];
        if (el.value === OTHER_MODEL) {
          cur.custom = true;
          renderSettingsJob(job);
          box.querySelector('[data-field=model]').focus();
          return;
        }
        cur[el.dataset.field] = el.value.trim();
        if (el.dataset.field !== 'client') return;
        if (job === 'tree' && !state.settings.analysis.client) renderSettingsJob('analysis');
        cur.custom = false;
        const client = state.settings.clients.find((c) => c.name === el.value);
        cur.model = client && client.defaults ? client.defaults[job] || '' : '';
        renderSettingsJob(job);
      });
    });
    const pick = box.querySelector('[data-pick]');
    if (pick) {
      pick.addEventListener('click', () => {
        state.settings[job].custom = false;
        renderSettingsJob(job);
      });
    }
    const test = box.querySelector('[data-test]');
    if (test) {
      test.disabled = state.readOnly;
      test.addEventListener('click', () => testSettings(job, test));
    }
    loadClientModels(state.settings[job].client);
  }

  async function loadSettings() {
    state.settings = await apiGet('/api/settings');
    renderSettingsJob('tree');
    renderSettingsJob('analysis');
    $('settings-language').value = state.settings.analysis.language;
    $('settings-language').disabled = state.readOnly;
    $('btn-settings-save').disabled = state.readOnly;
  }

  async function testSettings(job, btn) {
    btn.disabled = true;
    $('test-' + job).textContent = 'Asking the model…';
    let message;
    try {
      const res = await apiPost('/api/settings/test', effectiveJob(job));
      message = (res.ok ? 'Works. ' : 'Failed: ') + res.message;
    } catch (err) {
      message = 'Failed: ' + err.message;
    }
    btn.disabled = false;
    const el = $('test-' + job);
    if (el) el.textContent = message;
  }

  async function saveSettings(ev) {
    ev.preventDefault();
    try {
      state.settings.analysis.language = $('settings-language').value.trim();
      await apiPost('/api/settings', { tree: state.settings.tree, analysis: state.settings.analysis });
      await loadSettings();
      await loadAnalysis();
      showBanner('ok', 'Settings saved.');
    } catch (err) {
      showBanner('danger', err.message);
    }
  }

  function renderProposals() {
    $('tab-review-count').textContent = String(state.proposals.length);
    updateReviewCounts();
    renderAnalysisBar();

    const container = $('proposal-list');
    if (state.proposals.length === 0) {
      const awaiting = state.awaitingCommit.length > 0
        ? '<p class="kpi-sub">' + state.awaitingCommit.length + ' project proposal(s) are awaiting Git commit in your project repo.</p>'
        : '';
      container.innerHTML =
        '<div class="empty-state">' +
          '<h3>All caught up</h3>' +
          '<p>No pending proposals to review.</p>' +
          awaiting +
          '<button id="btn-empty-browse" class="btn btn-secondary">Browse memories</button>' +
        '</div>';
      const btn = $('btn-empty-browse');
      if (btn) btn.addEventListener('click', () => setView('browse'));
      return;
    }

    const showPlace = state.spaces.length > 1 || state.proposals.some((p) => p.scope === 'project');
    container.innerHTML = state.proposals.map((p, idx) => {
      const approved = state.approved.has(p.id);
      const focused = idx === state.focusedIndex ? ' focused' : '';
      const open = !p.analysis || state.expanded.has(p.id);
      const disabledAttr = state.readOnly ? ' disabled' : '';
      const tagsHtml = (p.tags || []).map((t) => '<span class="pill pill-muted">#' + escapeHtml(t) + '</span>').join('');
      const reasonHtml = p.forceNew && p.reason
        ? '<div class="alert alert-warn"><strong>Reason for new entry:</strong> ' + escapeHtml(p.reason) + '</div>'
        : '';
      const userHtml = p.source === 'user'
        ? '<div class="alert alert-ok"><strong>User asked:</strong> &ldquo;' + escapeHtml(p.userQuote || '') + '&rdquo;</div>'
        : '';
      const errHtml = p.error
        ? '<div class="alert alert-danger"><strong>Previous error:</strong> ' + escapeHtml(p.error) + '</div>'
        : '';

      const targetHtml = (p.scope !== 'project' && state.spaces.length > 1)
        ? '<label class="target-space">Goes to <select class="select" data-retarget="' + escapeHtml(p.id) + '"' + disabledAttr + '>' +
            (p.space ? '' : '<option value="" selected>(choose a space)</option>') +
            state.spaces.filter((s) => !s.readOnly || s.name === p.space).map((s) =>
              '<option value="' + escapeHtml(s.name) + '"' + (s.name === p.space ? ' selected' : '') + '>' + escapeHtml(s.label) + '</option>'
            ).join('') +
          '</select></label>'
        : '';

      let bodyHtml;
      if (p.currentEntry) {
        bodyHtml =
          '<div class="compare-grid">' +
            '<div class="compare-box">' +
              '<div class="compare-label">Current (' + escapeHtml(p.currentEntry.id) + ')</div>' +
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

      const heading = groupHeadingHtml(p);
      if (!isShown(p)) return heading;
      return (
        heading +
        '<article class="proposal-card' + (approved ? ' approved' : '') + focused + '" data-id="' + escapeHtml(p.id) + '" data-index="' + idx + '">' +
          '<div class="proposal-head">' +
            '<div class="proposal-title">' +
              (showPlace ? '<span class="pill pill-muted">' + escapeHtml(placeOf(p).label) + '</span>' : '') +
              '<h3>' + escapeHtml(p.analysis ? p.analysis.summary : p.summary) + '</h3>' +
              '<p class="kpi-sub">' + escapeHtml(factsText(p)) + '</p>' +
            '</div>' +
            '<div class="proposal-actions">' +
              '<button class="btn btn-secondary" data-act="edit"' + disabledAttr + '>Edit</button>' +
              '<button class="btn btn-ghost btn-danger-text" data-delete="' + escapeHtml(p.id) + '"' + disabledAttr + '>Delete</button>' +
            '</div>' +
          '</div>' +
          analysisHtml(p, disabledAttr) +
          marksHtml(p) +
          userHtml +
          errHtml +
          '<div class="proposal-decide">' +
            '<label class="approve-choice' + (approved ? ' selected' : '') + '" title="Saved to memory when you press Commit Batch">' +
              '<input type="checkbox" data-approve="' + escapeHtml(p.id) + '"' + (approved ? ' checked' : '') + disabledAttr + '>Approve' +
            '</label>' +
            (p.analysis
              ? '<button class="btn btn-ghost" data-act="toggle" aria-expanded="' + open + '">' + (open ? 'Hide full text' : 'Show full text') + '</button>'
              : '') +
          '</div>' +
          (open
            ? '<div class="' + (p.analysis ? 'proposal-full' : '') + '">' +
                (p.analysis ? '<div class="proposal-summary">' + escapeHtml(p.summary) + '</div>' : '') +
                targetHtml + reasonHtml + bodyHtml +
                '<div class="mark-row"><span class="kpi-sub">ID</span><span class="mono-id">' + escapeHtml(p.entryId) + '</span>' +
                  '<button class="btn-link" data-copy="' + escapeHtml(p.entryId) + '">Copy</button>' + tagsHtml + '</div>' +
              '</div>'
            : '') +
        '</article>'
      );
    }).join('');

    container.querySelectorAll('.proposal-card').forEach((card) => {
      const id = card.dataset.id;
      const idx = Number(card.dataset.index);
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('select, label.target-space, [data-delete], [data-copy]')) return;
        const choice = ev.target.closest('.approve-choice input');
        // A click on the text of the checkbox comes again as a click on its input.
        if (!choice && ev.target.closest('.approve-choice')) return;
        state.focusedIndex = idx;
        if (choice) {
          setApproved(id, choice.checked);
          renderProposals();
          const again = container.querySelector('.proposal-card[data-index="' + idx + '"] .approve-choice input');
          if (again) again.focus();
          return;
        }
        const btn = ev.target.closest('button[data-act]');
        if (!btn) { renderProposals(); return; }
        const act = btn.dataset.act;
        if (act === 'edit') {
          openProposalEditModal(id);
        } else if (act === 'toggle') {
          if (!state.expanded.delete(id)) state.expanded.add(id);
          renderProposals();
        } else if (act === 'use-revised') {
          useRevised(id);
        }
      });
    });
    bindRetargetSelects(container);
  }

  function bindRetargetSelects(container) {
    container.querySelectorAll('select[data-retarget]').forEach((sel) => {
      sel.addEventListener('change', () => {
        if (sel.value) retargetProposal(sel.dataset.retarget, sel.value);
      });
    });
  }

  function openProposalEditModal(id) {
    if (state.readOnly) return;
    const p = state.proposals.find((x) => x.id === id);
    if (!p) return;
    state.editTarget = { kind: 'proposal', id };
    $('edit-modal-title').textContent = 'Edit Proposal: ' + p.entryId;
    $('edit-summary').value = p.summary || '';
    $('edit-type').value = p.type || 'rule';
    $('edit-l0').value = p.l0 || 'line';
    $('edit-tags').value = (p.tags || []).join(', ');
    $('edit-body').value = p.body || '';
    $('edit-status-wrap').classList.add('hidden');
    $('edit-space-wrap').classList.add('hidden');
    $('edit-hygiene-error').classList.add('hidden');
    $('edit-hygiene-error').textContent = '';
    updateFieldHints();
    $('edit-modal').classList.remove('hidden');
    $('edit-summary').focus();
  }

  function openMemoryEditModal(entry) {
    if (state.readOnly || !entry) return;
    state.editTarget = { kind: 'memory', scope: entry.scope, id: entry.id, space: entry.space || '' };
    const canMove = entry.scope !== 'project' && entry.space && state.spaces.length > 1;
    $('edit-space-wrap').classList.toggle('hidden', !canMove);
    if (canMove) {
      $('edit-space').innerHTML = state.spaces.filter((s) => !s.readOnly || s.name === entry.space).map((s) =>
        '<option value="' + escapeHtml(s.name) + '"' + (s.name === entry.space ? ' selected' : '') + '>' + escapeHtml(s.label) + '</option>'
      ).join('');
    }
    $('edit-modal-title').textContent = 'Edit Memory: ' + entry.id;
    $('edit-summary').value = entry.summary || '';
    $('edit-type').value = entry.type || 'rule';
    $('edit-l0').value = entry.l0 || 'line';
    $('edit-tags').value = (entry.tags || []).join(', ');
    $('edit-status').value = entry.status || 'active';
    $('edit-body').value = entry.body || '';
    $('edit-status-wrap').classList.remove('hidden');
    $('edit-hygiene-error').classList.add('hidden');
    $('edit-hygiene-error').textContent = '';
    updateFieldHints();
    $('edit-modal').classList.remove('hidden');
    $('edit-summary').focus();
  }

  function closeEditModal() {
    state.editTarget = null;
    $('edit-modal').classList.add('hidden');
  }

  function openDeleteModal(entry) {
    if (state.readOnly || !entry) return;
    state.deleteTarget = { scope: entry.scope, id: entry.id, space: entry.space || '' };
    $('delete-modal-title').textContent = 'Delete Memory';
    $('delete-modal-note').textContent = 'This creates a Git removal commit (recoverable from Git history) and updates the startup index.';
    $('delete-modal-text').textContent = 'Delete "' + entry.id + '" (' + entry.scope + ')?';
    $('delete-modal').classList.remove('hidden');
  }

  function openProposalDeleteModal(ids, left = 0) {
    const first = state.proposals.find((x) => x.id === ids[0]);
    if (state.readOnly || !first) return;
    state.deleteTarget = { proposals: ids };
    $('delete-modal-title').textContent = ids.length === 1 ? 'Delete Proposal' : 'Delete ' + ids.length + ' Proposals';
    $('delete-modal-text').textContent = ids.length === 1
      ? 'Delete "' + first.summary + '" from the queue now?'
      : 'Delete all ' + ids.length + ' proposals of this group from the queue now?';
    $('delete-modal-note').textContent = 'This cannot be undone. Your saved memory does not change.' +
      (left > 0 ? ' ' + left + ' you dictated yourself stay in the queue.' : '');
    $('delete-modal').classList.remove('hidden');
    $('btn-delete-confirm').focus();
  }

  async function confirmDeleteProposals(ids) {
    closeDeleteModal();
    let deleted = 0;
    try {
      for (const id of ids) {
        await apiPost('/api/proposals/' + encodeURIComponent(id) + '/delete', {});
        state.proposals = state.proposals.filter((p) => p.id !== id);
        deleted++;
      }
      showBanner('ok', deleted === 1 ? 'Proposal deleted.' : deleted + ' proposals deleted.');
    } catch (err) {
      showBanner('danger', (deleted > 0 ? deleted + ' deleted, then: ' : '') + err.message);
    }
    renderProposals();
    await Promise.all([loadProposals(), loadAnalysis(), loadHealth()]).catch((e) => showBanner('danger', e.message));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showBanner('ok', 'Copied ' + text);
    } catch {
      showBanner('danger', 'The browser did not allow copying.');
    }
  }

  function closeDeleteModal() {
    state.deleteTarget = null;
    $('delete-modal').classList.add('hidden');
  }

  async function saveEditForm(ev) {
    ev.preventDefault();
    if (!state.editTarget) return;
    const errEl = $('edit-hygiene-error');
    errEl.classList.add('hidden');
    try {
      const tags = $('edit-tags').value.split(',').map((t) => t.trim()).filter(Boolean);
      const payload = {
        summary: $('edit-summary').value.trim(),
        type: $('edit-type').value,
        l0: $('edit-l0').value,
        tags,
        body: $('edit-body').value,
      };
      if (state.editTarget.kind === 'proposal') {
        const res = await apiPost('/api/proposals/' + encodeURIComponent(state.editTarget.id) + '/edit', payload);
        const idx = state.proposals.findIndex((x) => x.id === state.editTarget.id);
        if (idx !== -1 && res.proposal) {
          state.proposals[idx] = { ...state.proposals[idx], ...res.proposal };
        }
        closeEditModal();
        await loadProposals();
        showBanner('ok', 'Proposal updated.');
      } else {
        payload.status = $('edit-status').value;
        const { scope, id, space } = state.editTarget;
        const moveTo = !$('edit-space-wrap').classList.contains('hidden') ? $('edit-space').value : '';
        if (moveTo && moveTo !== space) payload.targetSpace = moveTo;
        const res = await apiPost(
          '/api/memories/' + encodeURIComponent(scope) + '/' + encodeURIComponent(id) + '/edit' + spaceQs(space),
          payload,
        );
        closeEditModal();
        showBanner('ok', res.message || 'Memory updated.');
        await Promise.all([loadMemories(), loadHealth()]);
        if (payload.targetSpace) {
          state.selectedMemoryKey = null;
          $('memory-detail').innerHTML = '<div class="empty-state">Select a memory entry to inspect, edit, or delete it.</div>';
          loadSpaces().catch(() => {});
        } else {
          await loadMemoryDetail(scope, id, space);
        }
      }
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

  async function undoDirectSave(e) {
    if (state.readOnly) return;
    try {
      const res = await apiPost('/api/memories/personal/' + encodeURIComponent(e.id) + '/undo', {});
      state.selectedMemoryKey = null;
      state.selectedMemoryEntry = null;
      $('memory-detail').innerHTML = '<div class="empty-state">Select a memory entry to inspect, edit, or delete it.</div>';
      if (res.pushResult && !res.pushResult.ok) {
        showBanner('warn', (res.message || 'Undone.') + ' ' + res.pushResult.message);
      } else {
        showBanner('ok', res.message || 'Undone.');
      }
      await Promise.all([loadMemories(), loadHealth()]);
    } catch (err) {
      showBanner('danger', err.message);
    }
  }

  async function confirmDeleteMemory() {
    if (!state.deleteTarget || state.readOnly) return;
    if (state.deleteTarget.proposals) return confirmDeleteProposals(state.deleteTarget.proposals);
    const { scope, id, space } = state.deleteTarget;
    try {
      const res = await apiPost(
        '/api/memories/' + encodeURIComponent(scope) + '/' + encodeURIComponent(id) + '/delete' + spaceQs(space),
        {},
      );
      closeDeleteModal();
      state.selectedMemoryKey = null;
      state.selectedMemoryEntry = null;
      $('memory-detail').innerHTML = '<div class="empty-state">Select a memory entry to inspect, edit, or delete it.</div>';
      showBanner('ok', res.message || 'Memory deleted.');
      await Promise.all([loadMemories(), loadHealth()]);
    } catch (err) {
      closeDeleteModal();
      showBanner('danger', err.message);
    }
  }

  async function commitBatch() {
    if (state.readOnly) return;
    const decisionsObj = {};
    for (const p of state.proposals) {
      decisionsObj[p.id] = state.approved.has(p.id) ? 'approve' : 'skip';
    }
    $('btn-commit-batch').disabled = true;
    try {
      const res = await apiPost('/api/review/commit', { decisions: decisionsObj });
      await loadProposals(); // first, so that saved cards do not stay on the page while the rest loads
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
      escapeHtml(res.skippedCount || 0) + ' still in the queue.' +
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
    const focused = state.proposals[state.focusedIndex];
    // Stable sort: inside a label the queue order stays.
    state.proposals = (data.proposals || []).sort((a, b) => labelRank(a) - labelRank(b));
    state.awaitingCommit = data.awaitingCommit || [];
    for (const id of [...state.approved]) {
      if (!state.proposals.some((p) => p.id === id)) state.approved.delete(id);
    }
    // The order can change; the focus stays on the same proposal.
    const focusedNow = focused ? state.proposals.findIndex((p) => p.id === focused.id) : -1;
    if (focusedNow !== -1) state.focusedIndex = focusedNow;
    if (state.focusedIndex >= state.proposals.length) state.focusedIndex = 0;
    renderReviewFilter();
    focusShown();
    renderProposals();
  }

  async function loadMemories() {
    const q = $('search-input').value.trim();
    const spaceSel = $('filter-space').value;
    const scope = spaceSel === 'project' ? 'project' : '';
    const space = spaceSel === 'project' ? '' : spaceSel;
    const type = $('filter-type').value;
    const status = $('filter-status').value;

    const params = new URLSearchParams();
    if (scope) params.set('scope', scope);
    if (space) params.set('space', space);
    if (type) params.set('type', type);
    if (status) params.set('status', status);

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

  function renderLoadingTabs() {
    const count = (key) => state.memories.filter((m) => m.startup === key).length;
    const shown = LOADS.filter((l) => count(l[0]) > 0 || l[0] === state.loadFilter);
    const tab = (key, text, n) =>
      '<button class="loading-tab' + (key ? ' load-' + key : '') + (key === state.loadFilter ? ' active' : '') + '" data-load="' + key + '" aria-pressed="' + (key === state.loadFilter) + '">' +
        text + ' <strong>' + n + '</strong></button>';
    $('loading-tabs').innerHTML = tab('', 'All', state.memories.length) + shown.map((l) => tab(l[0], l[1], count(l[0]))).join('');
    const current = LOADS.find((l) => l[0] === state.loadFilter);
    $('loading-hint').textContent = current ? current[2] : '';
  }

  function setLoadFilter(key) {
    state.loadFilter = key;
    renderMemoryList();
  }

  function renderMemoryList() {
    renderLoadingTabs();
    const list = $('memory-list');
    const memories = state.memories.filter((m) => !state.loadFilter || m.startup === state.loadFilter);
    if (memories.length === 0) {
      list.innerHTML = '<div class="empty-state">No matching memories.</div>';
      return;
    }
    list.innerHTML = memories.map((m) => {
      const key = (m.space || m.scope) + ':' + m.id;
      const active = state.selectedMemoryKey === key ? ' active' : '';
      return (
        '<button class="memory-item' + active + '" data-scope="' + escapeHtml(m.scope) + '" data-space="' + escapeHtml(m.space || '') + '" data-id="' + escapeHtml(m.id) + '">' +
          '<div class="memory-item-head">' +
            loadPill(m) +
            (state.spaces.length > 1 || m.scope === 'project' ? entryPill(m) : '') +
            (m.addedDirectly ? '<span class="pill pill-direct" title="Saved on your word, without review">added directly</span>' : '') +
          '</div>' +
          '<div class="memory-item-summary">' + escapeHtml(m.summary) + '</div>' +
          '<div class="memory-item-id">' + escapeHtml(m.id) + '</div>' +
        '</button>'
      );
    }).join('');

    list.querySelectorAll('.memory-item').forEach((btn) => {
      btn.addEventListener('click', () => loadMemoryDetail(btn.dataset.scope, btn.dataset.id, btn.dataset.space));
    });
  }

  async function loadMemoryDetail(scope, id, space) {
    state.selectedMemoryKey = (space || scope) + ':' + id;
    renderMemoryList();
    const detail = $('memory-detail');
    try {
      const data = await apiGet('/api/memories/' + encodeURIComponent(scope) + '/' + encodeURIComponent(id) + spaceQs(space));
      const e = data.entry;
      state.selectedMemoryEntry = e;
      const shadowHtml = e.shadowed
        ? '<div class="alert alert-warn">' + escapeHtml(e.shadowWarning || 'Shadowed by global entry.') + '</div>'
        : '';
      const linksHtml = (e.links || []).length > 0
        ? '<div style="margin-top:12px;"><strong>Links:</strong> ' + e.links.map((l) => '<span class="pill pill-muted">' + escapeHtml(l) + '</span>').join(' ') + '</div>'
        : '';
      const ds = data.directSave;
      const directHtml = ds
        ? '<div class="alert alert-ok"><strong>Added directly</strong> on your word (' + escapeHtml(ds.ts.slice(0, 10)) + '): &ldquo;' + escapeHtml(ds.quote) + '&rdquo;</div>'
        : '';
      const actionsHtml = state.readOnly
        ? '<span class="pill pill-muted">Read-only</span>'
        : '<div class="proposal-actions">' +
            (ds ? '<button id="btn-mem-undo" class="btn btn-secondary" title="Revert the commit that saved it">Undo</button>' : '') +
            '<button id="btn-mem-edit" class="btn btn-secondary">Edit</button>' +
            '<button id="btn-mem-delete" class="btn btn-reject">Delete</button>' +
          '</div>';

      detail.innerHTML =
        '<div class="proposal-head">' +
          '<div class="proposal-meta">' +
            '<span class="mono-id">' + escapeHtml(e.id) + '</span>' +
            entryPill(e) +
            '<span class="pill pill-muted">' + escapeHtml(e.type) + '</span>' +
            '<span class="pill pill-muted">' + escapeHtml(e.status) + '</span>' +
            loadPill(state.memories.find((m) => m.id === e.id && (m.space || m.scope) === (e.space || e.scope)) || {}) +
          '</div>' +
          actionsHtml +
        '</div>' +
        '<div class="proposal-summary">' + escapeHtml(e.summary) + '</div>' +
        directHtml +
        shadowHtml +
        '<div class="meta-grid">' +
          '<div class="meta-kv"><span class="meta-k">File</span><span class="meta-v">' + escapeHtml(e.filePath) + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Tags</span><span class="meta-v">' + escapeHtml((e.tags || []).join(', ') || '-') + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Last verified</span><span class="meta-v">' + escapeHtml(e.last_verified || '-') + '</span></div>' +
          '<div class="meta-kv"><span class="meta-k">Superseded by</span><span class="meta-v">' + escapeHtml(e.superseded_by || '-') + '</span></div>' +
        '</div>' +
        '<div class="md-body">' + renderMarkdown(e.body) + '</div>' +
        linksHtml;

      const editBtn = $('btn-mem-edit');
      const delBtn = $('btn-mem-delete');
      if (editBtn) editBtn.addEventListener('click', () => openMemoryEditModal(e));
      if (delBtn) delBtn.addEventListener('click', () => openDeleteModal(e));
      const undoBtn = $('btn-mem-undo');
      if (undoBtn) undoBtn.addEventListener('click', () => undoDirectSave(e));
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
    // The budget is for the rules; the fixed text around them comes on top of it.
    const startup = st.startup || { entryTokens: 0, loaded: 0, leftOut: 0 };
    const startupPct = st.tokenBudget > 0 ? Math.min(100, Math.round((startup.entryTokens / st.tokenBudget) * 100)) : 0;
    $('startup-mini-pill').textContent = 'Startup: ' + startupPct + '% full' + (startup.leftOut > 0 ? ', ' + startup.leftOut + ' left out' : '');

    const doc = data.doctor || { overall: 'PASS', checks: [] };
    const dot = $('tab-health-dot');
    dot.className = 'status-dot ' + String(doc.overall || 'PASS').toLowerCase();

    const overallPill = $('doctor-overall');
    overallPill.textContent = doc.overall || 'PASS';
    overallPill.className = 'pill ' + (doc.overall === 'FAIL' ? 'pill-danger' : doc.overall === 'WARN' ? 'pill-warn' : 'pill-ok');

    const barCls = startupPct > 95 ? 'danger' : startupPct >= 80 ? 'warn' : '';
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
        '<div class="kpi-label">Startup Budget</div>' +
        '<div class="kpi-value">' + escapeHtml(startup.entryTokens) + ' / ' + escapeHtml(st.tokenBudget || 1500) + '</div>' +
        '<div class="progress-track"><div class="progress-bar ' + barCls + '" style="width:' + startupPct + '%"></div></div>' +
        '<div class="kpi-sub">' + startup.loaded + ' memories load at startup (' + startupPct + '% of the budget). With the fixed text around them: ' + escapeHtml(st.l0Tokens || 0) + ' tokens.</div>' +
        (startup.leftOut > 0
          ? '<div class="alert alert-warn">' + startup.leftOut + ' more are meant for startup but do not fit. <button class="btn-link" data-show-left-out>Show them</button></div>'
          : '') +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">Active Memories</div>' +
        '<div class="kpi-value">' + escapeHtml(counts.total) + '</div>' +
        '<div class="kpi-sub">Team: ' + counts.team + ' · Personal: ' + counts.personal + ' · Project: ' + counts.project + '</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">Pending Review</div>' +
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
        ['Startup index reduction', (corpus.reductionPct ?? 0) + '% (' + (corpus.corpusTokens ?? 0) + ' -> ' + (corpus.l0Tokens ?? 0) + ' tok)'],
        ['MCP tool schema size', (stats.mcpSchema ? stats.mcpSchema.tokens : 0) + ' tokens'],
        ['Startup changes (last 7d)', String(stab.changesLast7Days ?? 0) + (stab.churnWarning ? ' (churn warning)' : '')],
        ['Searches (30d)', String((ret.nonEmptySearches || 0) + (ret.emptySearches || 0))],
        ['Reads per search', ret.getPerSearchRatio != null ? String(ret.getPerSearchRatio) : '-'],
        ['Zero-result rate', ret.zeroResultRatePct != null ? (ret.zeroResultRatePct + '%') : '-'],
        ['Search median latency', ret.medianLatencyMs != null ? (ret.medianLatencyMs + ' ms') : '-'],
        ['Proposals approved / rejected', String(funnel.approved || 0) + ' / ' + String(funnel.rejected || 0)],
      ];
      $('stats-body').innerHTML = rows.map(([k, v]) =>
        '<div class="stat-row"><span class="stat-k">' + escapeHtml(k) + '</span><span class="stat-v">' + escapeHtml(v) + '</span></div>'
      ).join('');
    }
    renderProposals();
  }

  async function loadAll() {
    await loadHealth();
    await loadSpaces().catch((e) => showBanner('warn', 'Spaces: ' + e.message));
    await Promise.all([loadProposals(), loadMemories(), loadAnalysis()]);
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
      const shown = state.proposals.filter(inFilter);
      const marked = shown.filter((p) => (p.checks || []).length > 0);
      for (const p of shown) {
        if (!marked.includes(p)) setApproved(p.id, true);
      }
      renderProposals();
      if (marked.length > 0) {
        showBanner('warn', marked.length + ' proposal(s) with a warning were left undecided. Look at them one by one.');
      }
    });
    $('proposal-list').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-group-toggle], [data-group-decide], [data-delete], [data-copy]');
      if (!btn) return;
      const d = btn.dataset;
      if (d.groupToggle) toggleGroup(Number(d.groupToggle));
      else if (d.groupDecide) decideGroup(Number(d.groupDecide));
      else if (d.delete) openProposalDeleteModal([d.delete]);
      else copyText(d.copy);
    });
    $('btn-analysis-start').addEventListener('click', () => analysisAction('start'));
    $('btn-analysis-stop').addEventListener('click', () => analysisAction('stop'));
    $('review-filter').addEventListener('change', () => setReviewFilter($('review-filter').value));
    $('btn-analysis-settings').addEventListener('click', () => setView('settings'));
    $('settings-form').addEventListener('submit', saveSettings);
    $('btn-commit-batch').addEventListener('click', commitBatch);
    $('btn-edit-close').addEventListener('click', closeEditModal);
    $('btn-edit-cancel').addEventListener('click', closeEditModal);
    $('edit-form').addEventListener('submit', saveEditForm);
    $('edit-type').addEventListener('change', updateFieldHints);
    $('edit-l0').addEventListener('change', updateFieldHints);
    $('btn-delete-close').addEventListener('click', closeDeleteModal);
    $('btn-delete-cancel').addEventListener('click', closeDeleteModal);
    $('btn-delete-confirm').addEventListener('click', confirmDeleteMemory);

    const triggerSearch = () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        loadMemories().catch((e) => showBanner('danger', e.message));
      }, 150);
    };
    $('search-input').addEventListener('input', triggerSearch);
    $('loading-tabs').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-load]');
      if (btn) setLoadFilter(btn.dataset.load);
    });
    $('health-kpis').addEventListener('click', (ev) => {
      if (!ev.target.closest('[data-show-left-out]')) return;
      for (const id of ['search-input', 'filter-space', 'filter-type']) $(id).value = '';
      $('filter-status').value = 'active';
      setLoadFilter('left-out');
      setView('browse');
      loadMemories().catch((e) => showBanner('danger', e.message));
    });
    $('space-add-form').addEventListener('submit', addSpaceFromForm);
    ['filter-space', 'filter-type', 'filter-status'].forEach((id) => {
      $(id).addEventListener('change', () => loadMemories().catch((e) => showBanner('danger', e.message)));
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!$('edit-modal').classList.contains('hidden')) { closeEditModal(); return; }
        if (!$('delete-modal').classList.contains('hidden')) { closeDeleteModal(); return; }
      }
      if (state.view !== 'review' || state.proposals.length === 0) return;
      if (!$('edit-modal').classList.contains('hidden') || !$('delete-modal').classList.contains('hidden')) return;
      const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
      const onChoice = tag === 'input' && ev.target.type === 'checkbox';
      if ((tag === 'input' && !onChoice) || tag === 'textarea' || tag === 'select') return;

      const current = state.proposals[state.focusedIndex];
      if (!current) return;
      if (ev.key === 'j' || ev.key === 'ArrowDown') {
        moveFocus(1);
        renderProposals();
      } else if (ev.key === 'k' || ev.key === 'ArrowUp') {
        moveFocus(-1);
        renderProposals();
      } else if (!isShown(current)) {
        return;
      } else if (!state.readOnly && ev.key === 'a') {
        setApproved(current.id, !state.approved.has(current.id));
        renderProposals();
      } else if (!state.readOnly && ev.key === 'd') {
        openProposalDeleteModal([current.id]);
      } else if (!state.readOnly && ev.key === 'e') {
        ev.preventDefault();
        openProposalEditModal(current.id);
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
