// ─────────────────────────────────────────────
// popup/popup.js — Popup UI Controller
// All service-worker communication via sendMsg()
// ─────────────────────────────────────────────

// ── State ──

let currentNotes = [];
let currentPageUrl = "";
let searchDebounceTimer = null;

// ── DOM refs (assigned in DOMContentLoaded) ──

let notebookSelect;
let createNotebookBtn;
let activeNotebookLabel;
let searchInput;
let notesList;
let emptyState;
let flowchartContainer;
let copyAllBtn;
let exportHtmlBtn;
let openPanelBtn;
let expandTabBtn;

// ─────────────────────────────────────────────
// Messaging helper
// ─────────────────────────────────────────────

/**
 * Send a message to the service worker and return the response.
 * @param {string} action
 * @param {Object} data  — additional payload fields
 * @returns {Promise<Object>}
 */
async function sendMsg(action, data = {}) {
  try {
    return await chrome.runtime.sendMessage({ action, ...data });
  } catch (error) {
    console.error(`[popup] sendMsg(${action}) failed:`, error);
    showError("Extension disconnected. Please reload the extension.");
    throw error;
  }
}

/**
 * Show an error banner in the popup.
 */
function showError(text) {
  const existing = document.getElementById("error-banner");
  if (existing) existing.remove();

  const banner = document.createElement("div");
  banner.id = "error-banner";
  banner.textContent = text;
  document.body.prepend(banner);
}

// ─────────────────────────────────────────────
// Initialisation
// ─────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
  // Grab DOM refs
  notebookSelect     = document.getElementById("notebook-select");
  createNotebookBtn  = document.getElementById("create-notebook-btn");
  activeNotebookLabel = document.getElementById("active-notebook-label");
  searchInput        = document.getElementById("search-input");
  notesList          = document.getElementById("notes-list");
  emptyState         = document.getElementById("empty-state");
  flowchartContainer = document.getElementById("flowchart-container");
  copyAllBtn         = document.getElementById("copy-all-btn");
  exportHtmlBtn      = document.getElementById("export-html-btn");
  openPanelBtn       = document.getElementById("open-panel-btn");
  expandTabBtn       = document.getElementById("expand-tab-btn");

  // Wire up event listeners
  notebookSelect.addEventListener("change", onNotebookChange);
  createNotebookBtn.addEventListener("click", onCreateNotebook);
  searchInput.addEventListener("input", onSearchInput);
  copyAllBtn.addEventListener("click", onCopyAll);
  exportHtmlBtn.addEventListener("click", onExportHTML);
  openPanelBtn.addEventListener("click", onOpenPanel);
  if (expandTabBtn) expandTabBtn.addEventListener("click", onExpandToTab);

  // Detect if we are running as a full tab (not popup)
  if (window.location.search.includes("tab=1") || window.innerWidth > 400) {
    if (window.location.search.includes("tab=1")) {
      document.body.classList.add("full-tab-mode");
      if (expandTabBtn) expandTabBtn.style.display = "none";
    }
  }

  // Listen for live NOTE_SAVED events from background
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "NOTE_SAVED") {
      init();
    }
  });

  // Boot
  init();
});

/**
 * Master init — load notebooks, active state, notes, and current tab URL.
 */
async function init() {
  try {
    // Get current tab URL for "current page" badge
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentPageUrl = tab?.url || "";

    // Load notebooks and active notebook in parallel
    const [nbRes, activeRes] = await Promise.all([
      sendMsg("GET_ALL_NOTEBOOKS"),
      sendMsg("GET_ACTIVE_NOTEBOOK"),
    ]);

    const notebooks = nbRes.notebooks || {};
    const activeNotebook = activeRes.notebook || "Default";

    populateNotebookDropdown(Object.keys(notebooks), activeNotebook);

    // Load notes for the active notebook
    const notesRes = await sendMsg("GET_NOTES", { notebookName: activeNotebook });
    currentNotes = notesRes.notes || [];

    // Count page notes for the badge
    const pageNotesCount = currentNotes.filter((n) => n.source_url === currentPageUrl).length;
    updateActiveLabel(activeNotebook, pageNotesCount);

    renderNotes(currentNotes, currentPageUrl);
  } catch (error) {
    console.error("[popup] init failed:", error);
  }
}

// ─────────────────────────────────────────────
// Notebook dropdown
// ─────────────────────────────────────────────

/**
 * Populate the <select> with notebook names + a "New Notebook" option.
 */
function populateNotebookDropdown(names, activeNotebook) {
  notebookSelect.innerHTML = "";

  for (const name of names) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    if (name === activeNotebook) opt.selected = true;
    notebookSelect.appendChild(opt);
  }

  // Separator + create option
  const sep = document.createElement("option");
  sep.disabled = true;
  sep.textContent = "────────────";
  notebookSelect.appendChild(sep);

  const createOpt = document.createElement("option");
  createOpt.value = "__create__";
  createOpt.textContent = "➕ New Notebook";
  notebookSelect.appendChild(createOpt);
}

/**
 * Update the active notebook pill label, optionally with page notes count.
 */
function updateActiveLabel(name, pageNotesCount) {
  let text = `Active: ${name}`;
  if (typeof pageNotesCount === "number" && pageNotesCount > 0) {
    text += ` · ${pageNotesCount} from this page`;
  }
  activeNotebookLabel.textContent = text;
}

/**
 * Dropdown change handler.
 */
async function onNotebookChange() {
  const value = notebookSelect.value;

  if (value === "__create__") {
    await onCreateNotebook();
    return;
  }

  try {
    await sendMsg("SWITCH_NOTEBOOK", { name: value });
    updateActiveLabel(value);
    const notesRes = await sendMsg("GET_NOTES", { notebookName: value });
    currentNotes = notesRes.notes || [];
    renderNotes(currentNotes, currentPageUrl);
  } catch (error) {
    console.error("[popup] onNotebookChange failed:", error);
  }
}

/**
 * Create notebook button / dropdown option handler.
 */
async function onCreateNotebook() {
  const name = prompt("Enter new notebook name:");
  if (!name || !name.trim()) {
    // Reset dropdown to current active if user cancelled
    const activeRes = await sendMsg("GET_ACTIVE_NOTEBOOK");
    notebookSelect.value = activeRes.notebook || "Default";
    return;
  }

  try {
    const res = await sendMsg("CREATE_NOTEBOOK", { name: name.trim() });
    if (res.error) {
      alert(res.error);
      return;
    }
    // Switch to the new notebook
    await sendMsg("SWITCH_NOTEBOOK", { name: name.trim() });
    await init();
  } catch (error) {
    console.error("[popup] onCreateNotebook failed:", error);
    alert("Failed to create notebook.");
  }
}

// ─────────────────────────────────────────────
// Render notes (tree view)
// ─────────────────────────────────────────────

/**
 * Build a tree from flat notes array.
 * Returns { topLevel: Note[], childrenMap: { parentId: Note[] } }
 */
function buildNoteTree(notes) {
  const childrenMap = {};
  const topLevel = [];

  for (const note of notes) {
    // Backfill defaults for notes saved before hierarchy was added
    if (note.parentId === undefined) note.parentId = null;
    if (note.order === undefined) note.order = 0;
    if (note.collapsed === undefined) note.collapsed = false;
  }

  for (const note of notes) {
    if (note.parentId) {
      if (!childrenMap[note.parentId]) childrenMap[note.parentId] = [];
      childrenMap[note.parentId].push(note);
    } else {
      topLevel.push(note);
    }
  }

  // Sort each group by order
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  topLevel.sort(byOrder);
  for (const key in childrenMap) {
    childrenMap[key].sort(byOrder);
  }

  return { topLevel, childrenMap };
}

/**
 * Render note cards into #notes-list as a hierarchical tree.
 * Handles search filtering, empty state, collapse/expand, and drag-drop.
 */
function renderNotes(notes, pageUrl) {
  flowchartContainer.classList.remove("visible");
  flowchartContainer.innerHTML = "";

  // Filter by search — if searching, show flat results
  const query = (searchInput.value || "").trim().toLowerCase();
  const filtered = query
    ? notes.filter((n) => n.content.toLowerCase().includes(query))
    : notes;

  if (filtered.length === 0) {
    notesList.innerHTML = "";
    emptyState.classList.add("visible");
    return;
  }
  emptyState.classList.remove("visible");

  // If searching, render flat (no tree hierarchy in search results)
  if (query) {
    const sorted = [...filtered].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );
    notesList.innerHTML = sorted.map((n) => buildNoteCardHTML(n, pageUrl, false)).join("");
  } else {
    // Render as tree
    const { topLevel, childrenMap } = buildNoteTree(filtered);
    let html = "";
    for (const note of topLevel) {
      html += buildNoteCardHTML(note, pageUrl, false);
      const children = childrenMap[note.id];
      if (children && children.length > 0) {
        const hidden = note.collapsed ? ' style="display:none"' : "";
        html += `<div class="note-children" data-parent="${note.id}"${hidden}>`;
        for (const child of children) {
          html += buildNoteCardHTML(child, pageUrl, true);
        }
        html += `</div>`;
      }
    }
    notesList.innerHTML = html;
  }

  // Attach event listeners
  notesList.querySelectorAll(".note-delete-btn").forEach((btn) => {
    btn.addEventListener("click", onDeleteNote);
  });
  notesList.querySelectorAll(".note-card").forEach((card) => {
    card.addEventListener("click", onCardClick);
  });
  notesList.querySelectorAll(".collapse-btn").forEach((btn) => {
    btn.addEventListener("click", onToggleCollapse);
  });

  // Drag-and-drop setup
  notesList.querySelectorAll(".note-card").forEach((card) => {
    card.addEventListener("dragstart", onDragStart);
    card.addEventListener("dragover", onDragOver);
    card.addEventListener("dragleave", onDragLeave);
    card.addEventListener("drop", onDrop);
    card.addEventListener("dragend", onDragEnd);
  });
}

// ─────────────────────────────────────────────
// Note card HTML builder
// ─────────────────────────────────────────────

/**
 * Build the HTML for a single note card.
 * @param {Object} note
 * @param {string} [pageUrl]
 * @param {boolean} isChild — true if rendering as a nested child
 * @returns {string}
 */
function buildNoteCardHTML(note, pageUrl, isChild) {
  const content = escapeHTML(note.content);
  const preview = content.length > 120 ? content.substring(0, 120) + "..." : content;
  const title = escapeHTML(note.source_title || "");
  const truncTitle = title.length > 40 ? title.substring(0, 40) + "..." : title;
  const isCurrentPage = pageUrl && note.source_url === pageUrl;

  const childClass = isChild ? " child-card" : "";
  const parentAttr = note.parentId ? ` data-parent-id="${note.parentId}"` : "";

  // Collapse button for headings that could have children
  let collapseBtn = "";
  if (note.type === "heading" && !isChild) {
    const icon = note.collapsed ? "▶" : "▼";
    collapseBtn = `<button class="collapse-btn" data-target="${note.id}" title="Toggle children">${icon}</button>`;
  }

  let html = `
    <div class="note-card${childClass}" data-id="${note.id}" data-notebook="${escapeHTML(note.notebook)}" data-type="${note.type}"${parentAttr} draggable="true">
      <button class="note-delete-btn" title="Delete note">✕</button>
      <div class="note-card-header">
        ${collapseBtn}
        <div class="note-type">${note.type}</div>
      </div>
      <div class="note-content">${preview}</div>`;

  if (note.comment) {
    html += `
      <div class="note-comment">💬 "${escapeHTML(note.comment)}"</div>`;
  }

  html += `
      <div class="note-meta">
        <span class="note-source" title="${escapeHTML(note.source_url || "")}">🔗 ${truncTitle}</span>
        ${isCurrentPage ? '<span class="note-current-page">Current page</span>' : ""}
        <span class="note-date">${getRelativeTime(note.created_at)}</span>
      </div>
    </div>`;

  return html;
}

// ─────────────────────────────────────────────
// Collapse / Expand
// ─────────────────────────────────────────────

async function onToggleCollapse(e) {
  e.stopPropagation();
  const btn = e.target.closest(".collapse-btn");
  if (!btn) return;

  const targetId = btn.dataset.target;
  const note = currentNotes.find((n) => n.id === targetId);
  if (!note) return;

  const newCollapsed = !note.collapsed;
  note.collapsed = newCollapsed;

  // Persist to storage
  try {
    await sendMsg("TOGGLE_COLLAPSED", {
      noteId: targetId,
      notebookName: note.notebook,
      collapsed: newCollapsed,
    });
  } catch (_) { /* continue with UI update even if persist fails */ }

  // Toggle children visibility
  const childrenContainer = notesList.querySelector(`.note-children[data-parent="${targetId}"]`);
  if (childrenContainer) {
    childrenContainer.style.display = newCollapsed ? "none" : "block";
  }
  btn.textContent = newCollapsed ? "▶" : "▼";
}

// ─────────────────────────────────────────────
// Drag-and-Drop
// ─────────────────────────────────────────────

let draggedNoteId = null;

function onDragStart(e) {
  const card = e.target.closest(".note-card");
  if (!card) return;
  draggedNoteId = card.dataset.id;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", card.dataset.id);
  card.classList.add("dragging");
}

function onDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const card = e.target.closest(".note-card");
  if (card && card.dataset.id !== draggedNoteId) {
    card.classList.add("drag-over");
  }
}

function onDragLeave(e) {
  const card = e.target.closest(".note-card");
  if (card) card.classList.remove("drag-over");
}

function onDragEnd(e) {
  draggedNoteId = null;
  notesList.querySelectorAll(".note-card").forEach((c) => {
    c.classList.remove("dragging", "drag-over");
  });
}

async function onDrop(e) {
  e.preventDefault();
  const targetCard = e.target.closest(".note-card");
  if (!targetCard || !draggedNoteId) return;
  targetCard.classList.remove("drag-over");

  const targetId = targetCard.dataset.id;
  if (targetId === draggedNoteId) return;

  const draggedNote = currentNotes.find((n) => n.id === draggedNoteId);
  const targetNote = currentNotes.find((n) => n.id === targetId);
  if (!draggedNote || !targetNote) return;

  let newParentId;
  let newOrder;

  if (targetNote.type === "heading" && !targetNote.parentId) {
    // Drop on heading → nest under it
    newParentId = targetNote.id;
    const siblings = currentNotes.filter((n) => n.parentId === targetNote.id);
    newOrder = siblings.length;
  } else {
    // Drop on regular note → insert after it at same level
    newParentId = targetNote.parentId || null;
    newOrder = (targetNote.order ?? 0) + 0.5;
  }

  // Update dragged note locally
  draggedNote.parentId = newParentId;
  draggedNote.order = newOrder;

  // Rebalance orders for all siblings of the new parent
  const siblings = currentNotes
    .filter((n) => (n.parentId || null) === (newParentId || null))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const updates = siblings.map((n, i) => {
    n.order = i;
    return { noteId: n.id, parentId: n.parentId || null, order: i };
  });

  // Also update the dragged note's parentId in the updates
  const draggedUpdate = updates.find((u) => u.noteId === draggedNoteId);
  if (draggedUpdate) {
    draggedUpdate.parentId = newParentId;
  }

  try {
    await sendMsg("REORDER_NOTES", {
      notebookName: draggedNote.notebook,
      updates,
    });
  } catch (err) {
    console.error("[popup] REORDER_NOTES failed:", err);
  }

  renderNotes(currentNotes, currentPageUrl);
  draggedNoteId = null;
}

/**
 * Escape HTML entities to prevent XSS.
 */
function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ─────────────────────────────────────────────
// Relative time
// ─────────────────────────────────────────────

/**
 * Convert an ISO 8601 timestamp to a human-readable relative string.
 * "Just now", "5 min ago", "2 hours ago", "Yesterday", "3 days ago"
 *
 * @param {string} isoString
 * @returns {string}
 */
function getRelativeTime(isoString) {
  const now = Date.now();
  const then = new Date(isoString).getTime();
  const diffMs = now - then;

  if (isNaN(then)) return "";

  const seconds = Math.floor(diffMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;

  // Fallback: absolute date
  return new Date(isoString).toLocaleDateString();
}

// ─────────────────────────────────────────────
// Search
// ─────────────────────────────────────────────

/**
 * Debounced search handler — 200ms delay.
 */
function onSearchInput() {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    renderNotes(currentNotes, currentPageUrl);
  }, 200);
}

// ─────────────────────────────────────────────
// Delete note
// ─────────────────────────────────────────────

/**
 * Delete button click handler.
 * Stops propagation so the card click (flowchart) doesn't fire.
 */
async function onDeleteNote(e) {
  e.stopPropagation();
  const card = e.target.closest(".note-card");
  if (!card) return;

  const noteId = card.dataset.id;
  const notebookName = card.dataset.notebook;

  try {
    const res = await sendMsg("DELETE_NOTE", { noteId, notebookName });
    if (res.error) {
      console.error("[popup] Delete failed:", res.error);
      return;
    }

    // Remove from local state and re-render
    currentNotes = currentNotes.filter((n) => n.id !== noteId);
    renderNotes(currentNotes, currentPageUrl);
  } catch (error) {
    console.error("[popup] onDeleteNote failed:", error);
  }
}

// ─────────────────────────────────────────────
// Card click — flowchart viewer
// ─────────────────────────────────────────────

/**
 * When a note card is clicked, show flowchart if type is "flowchart".
 */
async function onCardClick(e) {
  // Don't trigger if delete button was clicked
  if (e.target.closest(".note-delete-btn")) return;

  const card = e.target.closest(".note-card");
  if (!card) return;

  const noteType = card.dataset.type;
  if (noteType !== "flowchart") return;

  const noteId = card.dataset.id;
  const note = currentNotes.find((n) => n.id === noteId);
  if (!note) return;

  try {
    let mermaidCode = note.content;

    // If content is raw text (doesn't start with "flowchart"), convert it
    if (!mermaidCode.trim().startsWith("flowchart")) {
      const { textToFlowchart } = await import("../modules/flowchart.js");
      mermaidCode = textToFlowchart(note.content) || "flowchart LR\n  A([No steps detected])";
    }

    flowchartContainer.innerHTML = "";
    flowchartContainer.classList.add("visible");

    // mermaid.render returns { svg } in v10+
    if (typeof mermaid !== "undefined" && mermaid.render) {
      const diagramId = "mermaid-diagram-" + Date.now();
      const { svg } = await mermaid.render(diagramId, mermaidCode);
      flowchartContainer.innerHTML = svg;
    } else {
      flowchartContainer.innerHTML = `<pre style="color:#eee">${escapeHTML(mermaidCode)}</pre>`;
    }
  } catch (error) {
    console.error("[popup] Flowchart render failed:", error);
    flowchartContainer.innerHTML = `<pre style="color:#e94560">Flowchart render error:\n${escapeHTML(error.message)}</pre>`;
  }
}

// ─────────────────────────────────────────────
// Copy All
// ─────────────────────────────────────────────

/**
 * Format all current notes as plain text and copy to clipboard.
 */
async function onCopyAll() {
  try {
    const activeRes = await sendMsg("GET_ACTIVE_NOTEBOOK");
    const notebookName = activeRes.notebook || "Default";
    const notesRes = await sendMsg("GET_NOTES", { notebookName });
    const notes = notesRes.notes || [];

    if (notes.length === 0) {
      flashButton(copyAllBtn, "No notes!", 2000);
      return;
    }

    const text = notes
      .map((n) => {
        let block = `[${n.type.toUpperCase()}] ${n.content}`;
        if (n.comment) block += `\n💬 Comment: ${n.comment}`;
        block += `\nSource: ${n.source_title} (${n.source_url})`;
        block += `\nSaved: ${new Date(n.created_at).toLocaleString()}`;
        block += `\n---`;
        return block;
      })
      .join("\n");

    await navigator.clipboard.writeText(text);
    flashButton(copyAllBtn, "✓ Copied!", 2000);
  } catch (error) {
    console.error("[popup] onCopyAll failed:", error);
    flashButton(copyAllBtn, "Error!", 2000);
  }
}

// ─────────────────────────────────────────────
// Export HTML
// ─────────────────────────────────────────────

/**
 * Build a printable HTML page from all notes with layout support.
 * Supports: A4, Ruled Notebook, Study Sheet
 */
function buildExportHTML(notes, notebookName, layout) {
  const date = new Date().toLocaleDateString();
  const count = notes.length;

  // Helper to escape HTML
  function escapeHtml(str) {
    return (str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // Check if any notes are flowchart type
  const hasFlowcharts = notes.some((n) => n.type === "flowchart");

  /**
   * Convert flowchart note content to mermaid code (inline version of flowchart.js logic).
   * If content already starts with "flowchart", use it as-is.
   * Otherwise, attempt to extract steps and build mermaid code.
   */
  function toMermaidCode(content) {
    if (content.trim().startsWith("flowchart")) return content;

    // Inline step detection + extraction (mirrors modules/flowchart.js)
    const lower = content.toLowerCase();
    let stepCount = 0;
    if (lower.match(/step\s+\d+/gi)) stepCount += lower.match(/step\s+\d+/gi).length;
    if (content.match(/^\s*\d+\./gm)) stepCount += content.match(/^\s*\d+\./gm).length;
    if (lower.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)/gi))
      stepCount += lower.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)/gi).length;
    if (lower.match(/(^|\.\s+)(next|then|finally),/gi))
      stepCount += lower.match(/(^|\.\s+)(next|then|finally),/gi).length;

    if (stepCount < 2) return "flowchart LR\n  A([Start]) --> B[\"" + content.substring(0, 40).replace(/"/g, "'") + "\"] --> Z([End])";

    let steps = content.split(/[\n.;]/).map(s => s.trim()).filter(Boolean);
    steps = steps.map(s => {
      return s
        .replace(/^step\s+\d+\s*:\s*/i, "")
        .replace(/^\d+\.\s*/, "")
        .replace(/^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth),?\s*/i, "")
        .replace(/^(next|then|finally),?\s*/i, "")
        .trim();
    }).filter(Boolean).slice(0, 10);

    if (steps.length === 0) return "flowchart LR\n  A([Start]) --> Z([End])";

    const nodeIds = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    let code = "flowchart LR\n  A([Start])";
    for (let i = 0; i < steps.length; i++) {
      const id = nodeIds[i + 1];
      const label = steps[i].replace(/"/g, "'").substring(0, 40);
      code += ` --> ${id}["${label}"]`;
    }
    code += " --> Z([End])";
    return code;
  }

  /**
   * Build HTML for a single note's content, handling flowcharts specially.
   */
  function buildNoteContent(note) {
    if (note.type === "flowchart") {
      const mermaidCode = toMermaidCode(note.content);
      return `<pre class="mermaid">${escapeHtml(mermaidCode)}</pre>
              <details style="margin-top:6px"><summary style="font-size:11px;color:#888;cursor:pointer">View raw text</summary>
              <p style="font-size:12px;color:#666;margin-top:4px">${escapeHtml(note.content)}</p></details>`;
    }
    return escapeHtml(note.content);
  }

  // Build a tree from notes for hierarchy-aware rendering
  function buildTree(allNotes) {
    const cMap = {};
    const top = [];
    for (const n of allNotes) {
      if (!n.parentId) { top.push(n); }
      else {
        if (!cMap[n.parentId]) cMap[n.parentId] = [];
        cMap[n.parentId].push(n);
      }
    }
    const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
    top.sort(byOrder);
    for (const k in cMap) cMap[k].sort(byOrder);
    return { top, cMap };
  }

  const tree = buildTree(notes);

  // Build notes HTML based on layout
  let notesHtml = "";
  let layoutCSS = "";
  let layoutTitle = "";

  if (layout === "a4") {
    layoutTitle = "A4 Document";
    layoutCSS = `
      body { font-family: Georgia, serif; max-width: 800px; margin: 40px auto; color: #333; line-height: 1.6; }
      h1 { border-bottom: 2px solid #333; padding-bottom: 8px; font-size: 24px; }
      .note { margin: 20px 0; padding: 16px; border-left: 4px solid #555; page-break-inside: avoid; }
      .note.heading-note { border-left-color: #2196F3; }
      .note .children { margin-left: 20px; }
      .note.child-note { margin: 10px 0; padding: 12px; border-left: 3px solid #aaa; }
      .note-type { font-size: 11px; text-transform: uppercase; color: #888; letter-spacing: 1px; }
      .note-content { font-size: 15px; margin: 8px 0; }
      h3.heading-title { font-size: 17px; margin: 4px 0 8px; color: #222; }
      .note-source { font-size: 12px; color: #666; }
      .note-comment { font-style: italic; color: #888; font-size: 13px; margin-top: 6px; }
    `;

    function renderA4Note(n) {
      const isHeading = n.type === "heading";
      const children = tree.cMap[n.id] || [];
      let h = `<div class="note${isHeading ? " heading-note" : ""}">`;
      h += `<div class="note-type">${n.type.toUpperCase()}</div>`;
      if (isHeading) {
        h += `<h3 class="heading-title">${escapeHtml(n.content)}</h3>`;
      } else {
        h += `<div class="note-content">${buildNoteContent(n)}</div>`;
      }
      if (n.comment) h += `<div class="note-comment">💬 ${escapeHtml(n.comment)}</div>`;
      h += `<div class="note-source">📎 <a href="${escapeHtml(n.source_url)}">${escapeHtml(n.source_title)}</a> · ${new Date(n.created_at).toLocaleDateString()}</div>`;
      if (children.length > 0) {
        h += `<div class="children">`;
        for (const child of children) {
          h += `<div class="note child-note">`;
          h += `<div class="note-content">${buildNoteContent(child)}</div>`;
          if (child.comment) h += `<div class="note-comment">💬 ${escapeHtml(child.comment)}</div>`;
          h += `<div class="note-source">📎 ${escapeHtml(child.source_title)}</div>`;
          h += `</div>`;
        }
        h += `</div>`;
      }
      h += `</div>`;
      return h;
    }
    notesHtml = tree.top.map(renderA4Note).join("");
  } else if (layout === "ruled") {
    layoutTitle = "Ruled Notebook";
    layoutCSS = `
      body { 
        font-family: 'Courier New', monospace; 
        max-width: 720px; margin: 40px auto; color: #1a1a2e;
        background: white;
      }
      h1 { 
        font-size: 22px; color: #1a1a2e; text-align: center;
        border-bottom: 3px double #1a1a2e; padding-bottom: 8px; margin-bottom: 0;
      }
      .notebook-paper {
        background-image: repeating-linear-gradient(
          white 0px, white 27px, #c8d8f0 28px
        );
        padding: 40px 60px 40px 80px;
        min-height: 500px;
        border: 1px solid #ccc;
        box-shadow: 2px 2px 8px rgba(0,0,0,0.1);
        position: relative;
      }
      .notebook-paper::before {
        content: '';
        position: absolute;
        left: 60px; top: 0; bottom: 0;
        width: 1px;
        background: #f4a0a0;
      }
      .note { 
        line-height: 28px; 
        margin: 0;
        font-size: 14px;
      }
      .note-type-label { 
        color: #e94560; font-size: 11px; font-weight: bold;
        text-transform: uppercase; letter-spacing: 1px;
      }
      .note-content { margin: 0; }
      .note-source { color: #888; font-size: 11px; margin-bottom: 8px; }
      .note-divider { 
        border: none; border-top: 1px dashed #c8d8f0; 
        margin: 4px 0; 
      }
    `;
    function renderRuledNote(n, indent) {
      const prefix = indent ? "  ↳ " : "";
      const underline = n.type === "heading" ? "text-decoration:underline;font-weight:bold;" : "";
      let h = `<div class="note" style="${indent ? "margin-left:30px;" : ""}">`;
      h += `<span class="note-type-label">[${n.type}]</span> `;
      h += `<span class="note-content" style="${underline}">${prefix}${n.type === "flowchart" ? buildNoteContent(n) : escapeHtml(n.content)}</span>`;
      if (n.comment) h += `<br><span style="color:#888; font-style:italic">💬 ${escapeHtml(n.comment)}</span>`;
      h += `<div class="note-source">↳ ${escapeHtml(n.source_title)}</div>`;
      h += `<hr class="note-divider">`;
      h += `</div>`;
      return h;
    }

    notesHtml = `<div class="notebook-paper">`;
    for (const n of tree.top) {
      notesHtml += renderRuledNote(n, false);
      const children = tree.cMap[n.id] || [];
      for (const child of children) {
        notesHtml += renderRuledNote(child, true);
      }
    }
    notesHtml += `</div>`;
  } else if (layout === "study") {
    layoutTitle = "Study Sheet";
    layoutCSS = `
      body { font-family: Arial, sans-serif; max-width: 800px; margin: 30px auto; color: #333; }
      h1 { background: #1a1a2e; color: white; padding: 12px 20px; border-radius: 6px; font-size: 20px; }
      .meta { color: #666; font-size: 12px; margin: 8px 0 20px 0; }
      .section { margin-bottom: 24px; }
      .section-header { 
        background: #e94560; color: white; 
        padding: 6px 14px; border-radius: 4px; 
        font-size: 13px; font-weight: bold; text-transform: uppercase;
        letter-spacing: 1px; margin-bottom: 8px;
      }
      .study-table { width: 100%; border-collapse: collapse; }
      .study-table td { 
        padding: 8px 10px; border: 1px solid #ddd; 
        vertical-align: top; font-size: 13px;
      }
      .study-table td:first-child { 
        width: 30%; background: #f5f5f5; font-weight: bold; 
        color: #555;
      }
      .key-points { padding-left: 20px; }
      .key-points li { margin-bottom: 6px; font-size: 14px; line-height: 1.5; }
      .summary-box { 
        border: 2px solid #1a1a2e; border-radius: 6px; 
        padding: 16px; min-height: 80px; color: #333; font-size: 14px; 
      }
    `;

    // Separate notes by type (top-level only for some sections)
    const headings = notes.filter((n) => n.type === "heading" && !n.parentId);
    const keyPoints = notes.filter((n) => (n.type === "bullet" || n.type === "highlight") && !n.parentId);
    const details = notes.filter((n) => (n.type === "note" || n.type === "paragraph" || n.type === "bold") && !n.parentId);
    const comments = notes.filter((n) => n.type === "comment" && !n.parentId);
    const flowcharts = notes.filter((n) => n.type === "flowchart");

    notesHtml = `
      ${headings.length ? `
        <div class="section">
          <div class="section-header">📌 Main Topics</div>
          ${headings.map((h) => {
            const children = tree.cMap[h.id] || [];
            let s = `<div style="margin-bottom:12px"><strong style="font-size:15px">${escapeHtml(h.content)}</strong>`;
            if (children.length > 0) {
              s += `<ul class="key-points" style="margin-top:4px">`;
              s += children.map((c) => `<li>${escapeHtml(c.content)}</li>`).join("");
              s += `</ul>`;
            }
            s += `</div>`;
            return s;
          }).join("")}
        </div>` : ""}
      
      ${keyPoints.length ? `
        <div class="section">
          <div class="section-header">⚡ Key Points</div>
          <ul class="key-points">
            ${keyPoints.map((n) => `<li>${escapeHtml(n.content)}</li>`).join("")}
          </ul>
        </div>` : ""}
      
      ${details.length ? `
        <div class="section">
          <div class="section-header">📝 Notes & Details</div>
          <table class="study-table">
            ${details
              .map(
                (n) => `
              <tr>
                <td>${escapeHtml(n.source_title)}</td>
                <td>${escapeHtml(n.content)}
                  ${n.comment ? `<br><em style="color:#888">💬 ${escapeHtml(n.comment)}</em>` : ""}
                </td>
              </tr>
            `
              )
              .join("")}
          </table>
        </div>` : ""}
      
      ${comments.length ? `
        <div class="section">
          <div class="section-header">💬 Personal Comments</div>
          <ul class="key-points">
            ${comments
              .map(
                (n) => `
              <li>
                <em>"${escapeHtml(n.content)}"</em><br>
                <strong>My note:</strong> ${escapeHtml(n.comment || "")}
              </li>
            `
              )
              .join("")}
          </ul>
        </div>` : ""}
      
      ${flowcharts.length ? `
        <div class="section">
          <div class="section-header">🔀 Flowcharts</div>
          ${flowcharts.map((n) => `
            <div style="margin-bottom:16px">
              ${buildNoteContent(n)}
            </div>
          `).join("")}
        </div>` : ""}

      <div class="section">
        <div class="section-header">📋 Review Questions (write your own)</div>
        <div class="summary-box" style="min-height:120px; color:#ccc; font-style:italic">
          Use this space after printing...
        </div>
      </div>
    `;
  }

  // Include Mermaid CDN only if there are flowchart notes
  const mermaidScript = hasFlowcharts
    ? `<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"><\/script>
       <script>mermaid.initialize({ startOnLoad: true, theme: 'default' });<\/script>`
    : "";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(notebookName)} — ${layoutTitle}</title>
  <style>
    ${layoutCSS}
    .print-btn { position:fixed; top:20px; right:20px; padding:10px 20px; 
                 background:#1a1a2e; color:white; border:none; cursor:pointer; 
                 border-radius:4px; font-size:14px; z-index:999; }
    .print-btn:hover { background:#333; }
    @media print { .print-btn { display:none; } }
    .mermaid { background: #f9f9f9; padding: 16px; border-radius: 8px; margin: 8px 0; text-align: center; }
  </style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">🖨️ Print / Save PDF</button>
  <h1>📚 ${escapeHtml(notebookName)}</h1>
  <p class="meta">Layout: ${layoutTitle} · Exported: ${date} · ${count} notes</p>
  ${notesHtml}
  ${mermaidScript}
</body>
</html>`;
}

/**
 * Export handler — reads layout selector and builds HTML.
 */
async function onExportHTML() {
  try {
    const activeRes = await sendMsg("GET_ACTIVE_NOTEBOOK");
    const notebookName = activeRes.notebook || "Default";
    const notesRes = await sendMsg("GET_NOTES", { notebookName });
    const notes = notesRes.notes || [];

    if (notes.length === 0) {
      flashButton(exportHtmlBtn, "No notes!", 2000);
      return;
    }

    const layoutSelect = document.getElementById("export-layout-select");
    const layout = layoutSelect ? layoutSelect.value : "a4";
    const html = buildExportHTML(notes, notebookName, layout);

    // Use Blob URL for more reliable large exports
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");

    flashButton(exportHtmlBtn, "✓ Exported!", 2000);
  } catch (error) {
    console.error("[popup] onExportHTML failed:", error);
    flashButton(exportHtmlBtn, "Error!", 2000);
  }
}

// ─────────────────────────────────────────────
// Open Panel
// ─────────────────────────────────────────────

/**
 * Send TOGGLE_PANEL message to the active tab's content script.
 */
async function onOpenPanel() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab?.id) {
      flashButton(openPanelBtn, "No active tab!", 2000);
      return;
    }

    // Check if this is a valid web page (content scripts don't run on chrome://, chrome-extension://, etc.)
    const url = tab.url || "";
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      flashButton(openPanelBtn, "Open a web page first!", 2000);
      console.warn("[popup] Cannot open panel on non-web page:", url);
      return;
    }

    // Send message to content script
    // Content script is injected via manifest.json, so it should be available
    try {
      await chrome.tabs.sendMessage(tab.id, { action: "TOGGLE_PANEL" });
      console.log("[popup] TOGGLE_PANEL sent successfully");
    } catch (sendError) {
      // Content script might not be ready - this can happen on some pages
      console.error("[popup] Failed to send TOGGLE_PANEL:", sendError);
      flashButton(openPanelBtn, "Reload page & try again", 2000);
      
      // Log helpful debug info
      console.log("[popup] Tab URL:", url);
      console.log("[popup] Tab ID:", tab.id);
    }
  } catch (error) {
    console.error("[popup] onOpenPanel failed:", error);
    flashButton(openPanelBtn, "Error!", 2000);
  }
}

// ─────────────────────────────────────────────
// Expand to full tab
// ─────────────────────────────────────────────

/**
 * Open the popup as a full browser tab for more room.
 */
function onExpandToTab() {
  const popupUrl = chrome.runtime.getURL("popup/popup.html?tab=1");
  chrome.tabs.create({ url: popupUrl });
  window.close(); // Close the popup
}

// ─────────────────────────────────────────────
// UI helpers
// ─────────────────────────────────────────────

/**
 * Temporarily change a button's text, then revert.
 */
function flashButton(btn, text, ms) {
  const original = btn.textContent;
  btn.textContent = text;
  setTimeout(() => {
    btn.textContent = original;
  }, ms);
}
