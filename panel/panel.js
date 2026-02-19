// ─────────────────────────────────────────────
// panel/panel.js — Floating Panel Logic
// Runs inside the iframe, communicates with service worker
// ─────────────────────────────────────────────

// ── State ──

let activeNotebook = "Default";
let currentPageUrl = "";
let currentPageTitle = "";

// ── DOM refs ──

let closeBtn;
let notebookNameEl;
let currentPageSection;
let currentPageNotes;
let panelNotesList;
let panelEmpty;
let quickAddInput;
let quickAddBtn;

// ─────────────────────────────────────────────
// Messaging helper
// ─────────────────────────────────────────────

/**
 * Send a message to the service worker.
 * @param {string} action
 * @param {Object} data
 * @returns {Promise<Object>}
 */
async function sendMsg(action, data = {}) {
  return chrome.runtime.sendMessage({ action, ...data });
}

// ─────────────────────────────────────────────
// Initialisation
// ─────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
  // Grab DOM refs
  closeBtn = document.getElementById("close-panel-btn");
  notebookNameEl = document.getElementById("panel-notebook-name");
  currentPageSection = document.getElementById("current-page-section");
  currentPageNotes = document.getElementById("current-page-notes");
  panelNotesList = document.getElementById("panel-notes-list");
  panelEmpty = document.getElementById("panel-empty");
  quickAddInput = document.getElementById("quick-add-input");
  quickAddBtn = document.getElementById("quick-add-btn");

  // Event listeners
  closeBtn.addEventListener("click", onClose);
  quickAddBtn.addEventListener("click", onQuickAdd);
  quickAddInput.addEventListener("keydown", onQuickAddKeydown);

  // Listen for messages from content script (via postMessage)
  window.addEventListener("message", onMessageFromParent);

  // Boot
  init();
});

/**
 * Master init — load active notebook, current page URL, and notes.
 */
async function init() {
  try {
    // Get active notebook
    const activeRes = await sendMsg("GET_ACTIVE_NOTEBOOK");
    activeNotebook = activeRes.notebook || "Default";
    notebookNameEl.textContent = activeNotebook;

    // Get current tab URL and title from service worker
    const tabRes = await sendMsg("GET_CURRENT_TAB_URL");
    currentPageUrl = tabRes.url || "";
    currentPageTitle = tabRes.title || "Quick Note";

    // Get notes for active notebook
    const notesRes = await sendMsg("GET_NOTES", { notebookName: activeNotebook });
    const notes = notesRes.notes || [];

    renderPanelNotes(notes, currentPageUrl);
  } catch (error) {
    console.error("[panel] init failed:", error);
    showPanelError("Failed to load notes. Try reopening the panel.");
  }
}

// ─────────────────────────────────────────────
// Render notes
// ─────────────────────────────────────────────

/**
 * Build a tree from flat notes array.
 */
function buildTree(notes) {
  const childrenMap = {};
  const topLevel = [];
  for (const n of notes) {
    if (n.parentId === undefined) n.parentId = null;
    if (n.order === undefined) n.order = 0;
    if (n.collapsed === undefined) n.collapsed = false;
  }
  for (const n of notes) {
    if (n.parentId) {
      if (!childrenMap[n.parentId]) childrenMap[n.parentId] = [];
      childrenMap[n.parentId].push(n);
    } else {
      topLevel.push(n);
    }
  }
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  topLevel.sort(byOrder);
  for (const k in childrenMap) childrenMap[k].sort(byOrder);
  return { topLevel, childrenMap };
}

/**
 * Render notes into the panel as a tree, separating current-page notes.
 * @param {Array} notes
 * @param {string} pageUrl
 */
function renderPanelNotes(notes, pageUrl) {
  allPanelNotes = notes;

  // Current page section (flat)
  const fromThisPage = notes.filter((n) => n.source_url === pageUrl);
  if (fromThisPage.length > 0) {
    currentPageSection.style.display = "block";
    currentPageNotes.innerHTML = fromThisPage
      .map((note) => buildPanelNoteCard(note, true, false))
      .join("");
  } else {
    currentPageSection.style.display = "none";
    currentPageNotes.innerHTML = "";
  }

  // All notes as tree
  if (notes.length > 0) {
    const { topLevel, childrenMap } = buildTree(notes);
    let html = "";
    for (const note of topLevel) {
      html += buildPanelNoteCard(note, false, false);
      const children = childrenMap[note.id];
      if (children && children.length > 0) {
        const hidden = note.collapsed ? ' style="display:none"' : "";
        html += `<div class="panel-children" data-parent="${note.id}"${hidden}>`;
        for (const child of children) {
          html += buildPanelNoteCard(child, false, true);
        }
        html += `</div>`;
      }
    }
    panelNotesList.innerHTML = html;
    panelEmpty.classList.remove("visible");

    // Attach collapse handlers
    panelNotesList.querySelectorAll(".panel-collapse-btn").forEach((btn) => {
      btn.addEventListener("click", onPanelToggleCollapse);
    });
  } else {
    panelNotesList.innerHTML = "";
    panelEmpty.classList.add("visible");
  }
}

/**
 * Build HTML for a single panel note card.
 * @param {Object} note
 * @param {boolean} isCurrentPage
 * @param {boolean} isChild
 * @returns {string}
 */
function buildPanelNoteCard(note, isCurrentPage, isChild) {
  const content = escapeHTML(note.content);
  const preview = content.length > 80 ? content.substring(0, 80) + "..." : content;
  const sourceTitle = escapeHTML(note.source_title || "");

  let cardClass = isCurrentPage ? "panel-note-card current-page" : "panel-note-card";
  if (isChild) cardClass += " panel-child-card";

  let collapseBtn = "";
  if (note.type === "heading" && !isChild) {
    const icon = note.collapsed ? "▶" : "▼";
    collapseBtn = `<span class="panel-collapse-btn" data-id="${note.id}">${icon}</span> `;
  }

  return `
    <div class="${cardClass}" data-id="${note.id}">
      <div class="panel-note-content">${collapseBtn}${preview}</div>
      <div class="panel-note-meta">
        <span class="panel-note-type">${note.type}</span>
        <span>${sourceTitle}</span>
      </div>
    </div>
  `;
}

// Store panel notes for collapse state
let allPanelNotes = [];

async function onPanelToggleCollapse(e) {
  e.stopPropagation();
  const btn = e.target.closest(".panel-collapse-btn");
  if (!btn) return;

  const noteId = btn.dataset.id;
  const note = allPanelNotes.find((n) => n.id === noteId);
  if (!note) return;

  note.collapsed = !note.collapsed;

  try {
    await sendMsg("TOGGLE_COLLAPSED", {
      noteId,
      notebookName: note.notebook,
      collapsed: note.collapsed,
    });
  } catch (_) { /* UI still updates */ }

  const container = panelNotesList.querySelector(`.panel-children[data-parent="${noteId}"]`);
  if (container) {
    container.style.display = note.collapsed ? "none" : "block";
  }
  btn.textContent = note.collapsed ? "▶" : "▼";
}

/**
 * Escape HTML to prevent XSS.
 * @param {string} str
 * @returns {string}
 */
function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Show an error message in the panel.
 * @param {string} text
 */
function showPanelError(text) {
  panelNotesList.innerHTML = `
    <div style="text-align:center; padding:24px 12px; color:#e94560; font-size:12px;">
      ⚠️ ${escapeHTML(text)}
    </div>`;
  panelEmpty.classList.remove("visible");
}

// ─────────────────────────────────────────────
// Close button
// ─────────────────────────────────────────────

/**
 * Close button handler — send message to parent (content script).
 */
function onClose() {
  window.parent.postMessage({ action: "CLOSE_PANEL" }, "*");
}

// ─────────────────────────────────────────────
// Quick add
// ─────────────────────────────────────────────

/**
 * Quick add button handler.
 */
async function onQuickAdd() {
  const text = quickAddInput.value.trim();
  if (!text) return;

  try {
    const noteObject = {
      id: crypto.randomUUID(),
      type: "note",
      content: text,
      source_url: currentPageUrl,
      source_title: currentPageTitle,
      created_at: new Date().toISOString(),
      notebook: activeNotebook,
    };

    await sendMsg("ADD_NOTE", { note: noteObject });
    quickAddInput.value = "";
    await init(); // Refresh panel
  } catch (error) {
    console.error("[panel] onQuickAdd failed:", error);
  }
}

/**
 * Quick add textarea keydown handler.
 * Submit on Enter (without Shift).
 */
function onQuickAddKeydown(e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    onQuickAdd();
  }
}

// ─────────────────────────────────────────────
// Message listener (from content script)
// ─────────────────────────────────────────────

/**
 * Handle postMessage events from content script.
 * @param {MessageEvent} event
 */
function onMessageFromParent(event) {
  // Security: only accept messages from our extension context
  // (In a real extension, you might want to verify event.origin)
  
  const message = event.data;
  if (!message || !message.action) return;

  switch (message.action) {
    case "NOTE_SAVED":
      console.log("[panel] NOTE_SAVED received, refreshing...");
      init();
      break;

    case "REFRESH_NOTES":
      console.log("[panel] REFRESH_NOTES received, refreshing...");
      init();
      break;

    default:
      // Unknown action — ignore
      break;
  }
}
