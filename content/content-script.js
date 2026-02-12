// ─────────────────────────────────────────────
// content/content-script.js — Page-level message handler
// Handles prompts, pickers, panel injection, and NOTE_SAVED forwarding
// ─────────────────────────────────────────────

// ── Panel state ──

let panelIframe = null;
let panelVisible = false;

// ─────────────────────────────────────────────
// Helper — get active notebook name from background
// ─────────────────────────────────────────────

/**
 * Ask the service worker for the currently active notebook name.
 * @returns {Promise<string>} notebook name, defaults to "Default"
 */
async function getActiveNotebookFromStorage() {
  try {
    const res = await chrome.runtime.sendMessage({
      action: "GET_ACTIVE_NOTEBOOK",
    });
    return res.notebook || "Default";
  } catch (error) {
    console.error("[content-script] getActiveNotebookFromStorage failed:", error);
    return "Default";
  }
}

// ─────────────────────────────────────────────
// Panel injection and control
// ─────────────────────────────────────────────

/**
 * Inject the floating panel iframe into the page.
 * Checks for existing panel before injecting to avoid duplicates.
 */
function injectPanel() {
  // Ensure document.body exists
  if (!document.body) {
    console.error("[content-script] document.body not ready, cannot inject panel");
    return;
  }

  // Check if panel already exists
  const existing = document.getElementById("ai-notes-panel");
  if (existing) {
    panelIframe = existing;
    panelVisible = true;
    // Make sure it's visible
    panelIframe.style.transform = "translateX(0)";
    return;
  }

  // Create iframe element
  const iframe = document.createElement("iframe");
  iframe.id = "ai-notes-panel";
  iframe.src = chrome.runtime.getURL("panel/panel.html");
  iframe.style.cssText = `
    position: fixed;
    right: 0;
    top: 0;
    width: 320px;
    height: 100vh;
    border: none;
    z-index: 2147483647;
    box-shadow: -4px 0 20px rgba(0, 0, 0, 0.5);
    transition: transform 0.3s ease;
    transform: translateX(0);
  `;

  document.body.appendChild(iframe);
  panelIframe = iframe;
  panelVisible = true;

  console.log("[content-script] Panel injected successfully.");
}

/**
 * Toggle panel visibility with slide animation.
 */
function togglePanel() {
  if (!panelIframe) {
    injectPanel();
    return;
  }

  if (panelVisible) {
    // Slide out (hide)
    panelIframe.style.transform = "translateX(100%)";
    panelVisible = false;
  } else {
    // Slide in (show)
    panelIframe.style.transform = "translateX(0)";
    panelVisible = true;
  }
}

/**
 * Send a message to the panel iframe via postMessage.
 * @param {Object} message
 */
function sendToPanel(message) {
  if (panelIframe && panelIframe.contentWindow) {
    panelIframe.contentWindow.postMessage(message, "*");
    console.log("[content-script] Sent to panel:", message.action);
  } else {
    console.warn("[content-script] Panel not ready, cannot send message.");
  }
}

// ─────────────────────────────────────────────
// Message listener — from service worker
// ─────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.action) {
        // ── Panel control ──

        case "TOGGLE_PANEL": {
          try {
            togglePanel();
            sendResponse({ success: true });
          } catch (error) {
            console.error("[content-script] TOGGLE_PANEL failed:", error);
            sendResponse({ success: false, error: error.message });
          }
          break;
        }

        case "OPEN_PANEL": {
          try {
            injectPanel();
            sendResponse({ success: true });
          } catch (error) {
            console.error("[content-script] OPEN_PANEL failed:", error);
            sendResponse({ success: false, error: error.message });
          }
          break;
        }

        // ── Note saved — forward to panel ──

        case "NOTE_SAVED": {
          console.log("[content-script] Note saved:", message.note);
          sendToPanel({ action: "NOTE_SAVED", note: message.note });
          sendResponse({ success: true });
          break;
        }

        // ── Comment prompt ──

        case "PROMPT_COMMENT": {
          const preview = message.selectedText.substring(0, 60);
          const comment = window.prompt(
            `Add your comment for:\n"${preview}..."`
          );

          if (comment && comment.trim()) {
            const notebook = await getActiveNotebookFromStorage();
            await chrome.runtime.sendMessage({
              action: "ADD_NOTE",
              note: {
                id: crypto.randomUUID(),
                type: "comment",
                content: message.selectedText,
                comment: comment.trim(),
                source_url: message.sourceUrl,
                source_title: message.sourceTitle,
                created_at: new Date().toISOString(),
                notebook: notebook,
              },
            });
            console.log("[content-script] Comment note saved.");
          }
          break;
        }

        // ── Append to existing note picker ──

        case "SHOW_APPEND_PICKER": {
          const response = await chrome.runtime.sendMessage({
            action: "GET_NOTES_FOR_APPEND",
          });
          const notes = response.notes || [];

          if (notes.length === 0) {
            alert("No existing notes to append to. Save a note first.");
            break;
          }

          // Build a numbered list for window.prompt
          const noteList = notes
            .map(
              (n, i) =>
                `${i + 1}. ${n.content.substring(0, 50)}...`
            )
            .join("\n");

          const choice = window.prompt(
            `Which note to append to? Enter number:\n\n${noteList}`
          );

          const choiceNum = parseInt(choice, 10) - 1;

          if (!isNaN(choiceNum) && notes[choiceNum]) {
            await chrome.runtime.sendMessage({
              action: "APPEND_TO_NOTE",
              noteId: notes[choiceNum].id,
              notebookName: notes[choiceNum].notebook,
              appendText: "\n" + message.selectedText,
            });
            console.log(
              `[content-script] Appended text to note ${notes[choiceNum].id}.`
            );
          }
          break;
        }

        default:
          // Unknown action — ignore silently
          break;
      }
    } catch (error) {
      console.error("[content-script] Message handler failed:", error);
    }
  })();

  // Return true so the port stays open for async sendResponse
  return true;
});

// ─────────────────────────────────────────────
// Message listener — from panel (via postMessage)
// ─────────────────────────────────────────────

window.addEventListener("message", (event) => {
  // Only handle messages from our panel iframe
  const message = event.data;
  if (!message || !message.action) return;

  switch (message.action) {
    case "CLOSE_PANEL":
      togglePanel();
      break;

    default:
      // Unknown action — ignore
      break;
  }
});
