// ─────────────────────────────────────────────
// background/service-worker.js — Extension Background Brain
// Handles install, context menus, and message routing
// ─────────────────────────────────────────────

import {
  initStorage,
  getAllNotebooks,
  getNotes,
  addNote,
  deleteNote,
  createNotebook,
  deleteNotebook,
  setActiveNotebook,
  getActiveNotebook,
  appendToNote,
  updateNoteFields,
  reorderNotes,
} from "../modules/storage.js";

// ─────────────────────────────────────────────
// Auto-nesting: track last heading per notebook
// ─────────────────────────────────────────────

const HEADING_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes

async function getLastHeading(notebookName) {
  const data = await chrome.storage.local.get("lastHeadingByNotebook");
  const map = data.lastHeadingByNotebook || {};
  const entry = map[notebookName];
  if (!entry) return null;

  const age = Date.now() - new Date(entry.timestamp).getTime();
  if (age > HEADING_EXPIRY_MS) return null;
  return entry;
}

async function setLastHeading(notebookName, headingId) {
  const data = await chrome.storage.local.get("lastHeadingByNotebook");
  const map = data.lastHeadingByNotebook || {};
  map[notebookName] = { headingId, timestamp: new Date().toISOString() };
  await chrome.storage.local.set({ lastHeadingByNotebook: map });
}

/**
 * Determine parentId and order for a new note based on auto-nesting rules.
 */
async function resolveNesting(notebookName, noteType) {
  const notes = await getNotes(notebookName);

  if (noteType === "heading") {
    const topLevel = notes.filter((n) => !n.parentId);
    return { parentId: null, order: topLevel.length };
  }

  const lastHeading = await getLastHeading(notebookName);
  if (lastHeading) {
    const children = notes.filter((n) => n.parentId === lastHeading.headingId);
    return { parentId: lastHeading.headingId, order: children.length };
  }

  const topLevel = notes.filter((n) => !n.parentId);
  return { parentId: null, order: topLevel.length };
}

// ─────────────────────────────────────────────
// Menu item ID → note type mapping
// ─────────────────────────────────────────────

const MENU_ID_TO_TYPE = {
  "save-note": "note",
  "save-heading": "heading",
  "save-bullet": "bullet",
  "save-paragraph": "paragraph",
  "save-highlight": "highlight",
  "save-bold": "bold",
  "convert-flowchart": "flowchart",
  "save-to-notebook": "note",
};

// ─────────────────────────────────────────────
// Context menu definitions
// ─────────────────────────────────────────────

const CONTEXT_MENU_ITEMS = [
  { id: "save-note",          title: "📝 Save as Note",            contexts: ["selection"] },
  { id: "save-heading",       title: "📌 Save as Heading",         contexts: ["selection"] },
  { id: "save-bullet",        title: "• Save as Bullet Point",     contexts: ["selection"] },
  { id: "save-paragraph",     title: "¶ Save as Paragraph",        contexts: ["selection"] },
  { id: "save-highlight",     title: "🔆 Highlight Text",          contexts: ["selection"] },
  { id: "save-bold",          title: "𝐁 Save as Bold Note",       contexts: ["selection"] },
  { id: "separator-1",        type: "separator",                   contexts: ["selection"] },
  { id: "convert-flowchart",  title: "🔀 Convert to Flowchart",    contexts: ["selection"] },
  { id: "separator-comment",  type: "separator",                   contexts: ["selection"] },
  { id: "add-comment",        title: "💬 Add Personal Comment",    contexts: ["selection"] },
  { id: "append-note",        title: "➕ Append to Existing Note", contexts: ["selection"] },
  { id: "separator-2",        type: "separator",                   contexts: ["selection"] },
  { id: "save-to-notebook",   title: "📚 Save to Active Notebook", contexts: ["selection"] },
  { id: "save-to-specific",   title: "📂 Save to Notebook →",     contexts: ["selection"] },
];

// ─────────────────────────────────────────────
// buildNotebookSubmenu — dynamic children under
// "Save to Notebook →"
// ─────────────────────────────────────────────

/**
 * Rebuild the dynamic sub-items under the "save-to-specific" parent.
 * Removes previous children, reads current notebooks from storage,
 * and creates one child menu item per notebook.
 */
async function buildNotebookSubmenu() {
  try {
    // Remove previously tracked child IDs
    const tracked = await chrome.storage.local.get("notebookMenuIds");
    const existingIds = tracked.notebookMenuIds || [];

    for (const id of existingIds) {
      try {
        chrome.contextMenus.remove(id);
      } catch (_) {
        // may already be gone — ignore
      }
    }

    const storageData = await chrome.storage.local.get("notebooks");
    const notebooks = storageData.notebooks || { Default: [] };
    const notebookNames = Object.keys(notebooks);
    const newIds = [];

    for (const name of notebookNames) {
      const itemId = "notebook-" + name;
      chrome.contextMenus.create({
        id: itemId,
        parentId: "save-to-specific",
        title: name,
        contexts: ["selection"],
      });
      newIds.push(itemId);
    }

    await chrome.storage.local.set({ notebookMenuIds: newIds });
    console.log(
      `[service-worker] Notebook submenu rebuilt (${newIds.length} items).`
    );
  } catch (error) {
    console.error("[service-worker] buildNotebookSubmenu failed:", error);
  }
}

// ─────────────────────────────────────────────
// onInstalled — init storage + register menus
// ─────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  try {
    await initStorage();
    console.log("[service-worker] Storage initialised.");

    // Register all static context menu items
    for (const item of CONTEXT_MENU_ITEMS) {
      chrome.contextMenus.create(item);
    }
    console.log("[service-worker] Context menu items registered.");

    // Build dynamic notebook submenu
    await buildNotebookSubmenu();
  } catch (error) {
    console.error("[service-worker] onInstalled failed:", error);
  }
});

// ─────────────────────────────────────────────
// Context menu click handler
// ─────────────────────────────────────────────

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const selectionText = info.selectionText;
    if (!selectionText) {
      return; // nothing selected — exit silently
    }

    const menuItemId = info.menuItemId;

    // ── Special actions that delegate to content script ──

    if (menuItemId === "add-comment") {
      try {
        await chrome.tabs.sendMessage(tab.id, {
          action: "PROMPT_COMMENT",
          selectedText: selectionText,
          sourceUrl: tab.url,
          sourceTitle: tab.title,
        });
      } catch (_) {
        // Content script may not be injected — ignore
      }
      return; // Don't save yet — wait for user input
    }

    if (menuItemId === "append-note") {
      try {
        await chrome.tabs.sendMessage(tab.id, {
          action: "SHOW_APPEND_PICKER",
          selectedText: selectionText,
          sourceUrl: tab.url,
          sourceTitle: tab.title,
        });
      } catch (_) {
        // Content script may not be injected — ignore
      }
      return; // Don't save yet — user picks target note
    }

    // ── Determine note type and target notebook ──

    let noteType = MENU_ID_TO_TYPE[menuItemId];
    let targetNotebookOverride = null;

    // Dynamic notebook submenu clicks: "notebook-SomeName"
    if (!noteType && typeof menuItemId === "string" && menuItemId.startsWith("notebook-")) {
      const targetNotebook = menuItemId.replace("notebook-", "");
      noteType = "note";
      targetNotebookOverride = targetNotebook;
    }

    // Ignore clicks on separators or unrecognised items
    if (!noteType) {
      return;
    }

    const activeNotebook = await getActiveNotebook();
    const targetNotebook = targetNotebookOverride || activeNotebook;

    // Auto-nesting: determine parentId and order
    const nesting = await resolveNesting(targetNotebook, noteType);

    const noteObject = {
      id: crypto.randomUUID(),
      type: noteType,
      content: selectionText,
      source_url: tab.url,
      source_title: tab.title,
      created_at: new Date().toISOString(),
      notebook: targetNotebook,
      parentId: nesting.parentId,
      order: nesting.order,
      collapsed: false,
    };

    await addNote(noteObject);

    // Track heading for future auto-nesting
    if (noteType === "heading") {
      await setLastHeading(targetNotebook, noteObject.id);
    }
    console.log(
      `[service-worker] Saved "${noteType}" note to "${noteObject.notebook}".`
    );

    // Flash badge feedback
    try {
      chrome.action.setBadgeBackgroundColor({ color: "#4CAF50" });
      chrome.action.setBadgeText({ text: "\u2713", tabId: tab.id });
      setTimeout(() => {
        chrome.action.setBadgeText({ text: "", tabId: tab.id });
      }, 1500);
    } catch (_) {
      // Badge API may fail on some pages — ignore
    }

    // Notify the content script that a note was saved
    try {
      await chrome.tabs.sendMessage(tab.id, {
        action: "NOTE_SAVED",
        note: noteObject,
      });
    } catch (_) {
      // Content script may not be injected on this page — ignore
    }
  } catch (error) {
    console.error("[service-worker] contextMenus.onClicked failed:", error);
  }
});

// ─────────────────────────────────────────────
// Message router — chrome.runtime.onMessage
// ─────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Wrap in an async IIFE so we can use await
  (async () => {
    try {
      switch (message.action) {
        // ── Notebook queries ──

        case "GET_ACTIVE_NOTEBOOK": {
          const notebook = await getActiveNotebook();
          sendResponse({ notebook });
          break;
        }

        case "GET_ALL_NOTEBOOKS": {
          const notebooks = await getAllNotebooks();
          sendResponse({ notebooks });
          break;
        }

        case "CREATE_NOTEBOOK": {
          await createNotebook(message.name);
          await buildNotebookSubmenu(); // refresh dynamic submenu
          sendResponse({ success: true });
          break;
        }

        case "SWITCH_NOTEBOOK": {
          await setActiveNotebook(message.name);
          sendResponse({ success: true });
          break;
        }

        // ── Note CRUD ──

        case "DELETE_NOTE": {
          await deleteNote(message.noteId, message.notebookName);
          sendResponse({ success: true });
          break;
        }

        case "DELETE_NOTEBOOK": {
          await deleteNotebook(message.name);
          await buildNotebookSubmenu(); // refresh dynamic submenu
          sendResponse({ success: true });
          break;
        }

        case "GET_NOTES": {
          const notes = await getNotes(message.notebookName);
          sendResponse({ notes });
          break;
        }

        // ── Comment & Append actions from content script ──

        case "ADD_NOTE": {
          await addNote(message.note);
          // Also notify the active tab's content script
          try {
            const currentTabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (currentTabs[0]?.id) {
              await chrome.tabs.sendMessage(currentTabs[0].id, {
                action: "NOTE_SAVED",
                note: message.note,
              });
            }
          } catch (_) {
            // Content script may not be ready — ignore
          }
          sendResponse({ success: true });
          break;
        }

        case "GET_NOTES_FOR_APPEND": {
          const activeNb = await getActiveNotebook();
          const appendNotes = await getNotes(activeNb);
          sendResponse({ notes: appendNotes });
          break;
        }

        case "APPEND_TO_NOTE": {
          await appendToNote(
            message.noteId,
            message.notebookName,
            message.appendText
          );
          sendResponse({ success: true });
          break;
        }

        // ── Hierarchy operations ──

        case "UPDATE_NOTE_FIELDS": {
          await updateNoteFields(
            message.noteId,
            message.notebookName,
            message.fields
          );
          sendResponse({ success: true });
          break;
        }

        case "REORDER_NOTES": {
          await reorderNotes(message.notebookName, message.updates);
          sendResponse({ success: true });
          break;
        }

        case "TOGGLE_COLLAPSED": {
          await updateNoteFields(
            message.noteId,
            message.notebookName,
            { collapsed: message.collapsed }
          );
          sendResponse({ success: true });
          break;
        }

        // ── Panel-specific actions ──

        case "GET_CURRENT_TAB_URL": {
          const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
          sendResponse({
            url: tabs[0]?.url || "",
            title: tabs[0]?.title || "",
          });
          break;
        }

        default:
          sendResponse({ error: `Unknown action: ${message.action}` });
      }
    } catch (error) {
      console.error("[service-worker] onMessage handler failed:", error);
      sendResponse({ error: error.message });
    }
  })();

  // Return true to indicate we will call sendResponse asynchronously
  return true;
});
