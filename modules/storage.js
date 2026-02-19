// ─────────────────────────────────────────────
// modules/storage.js — Chrome Storage Layer
// All chrome.storage.local operations for AI Smart Notes
// ─────────────────────────────────────────────

const REQUIRED_NOTE_FIELDS = [
  "id",
  "type",
  "content",
  "source_url",
  "source_title",
  "created_at",
  "notebook",
];

/**
 * Read the full storage state.
 * @returns {Promise<{notebooks: Object, activeNotebook: string}>}
 */
async function _getStorageData() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(["notebooks", "activeNotebook"], (result) => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      resolve(result);
    });
  });
}

/**
 * Write a partial update to storage.
 * @param {Object} data — key/value pairs to set
 * @returns {Promise<void>}
 */
async function _setStorageData(data) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(data, () => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      resolve();
    });
  });
}

// ─────────────────────────────────────────────
// 1. initStorage
// ─────────────────────────────────────────────

/**
 * Initialise storage with the default schema if it is empty.
 * Call once from the service-worker `onInstalled` handler.
 *
 * Default state:
 *   { notebooks: { "Default": [] }, activeNotebook: "Default" }
 *
 * @returns {Promise<void>}
 */
export async function initStorage() {
  try {
    const data = await _getStorageData();

    if (!data.notebooks || Object.keys(data.notebooks).length === 0) {
      await _setStorageData({
        notebooks: { Default: [] },
        activeNotebook: "Default",
      });
      console.log("[storage] Initialised with default schema.");
    } else {
      console.log("[storage] Storage already initialised — skipping.");
    }
  } catch (error) {
    console.error("[storage] initStorage failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 2. getAllNotebooks
// ─────────────────────────────────────────────

/**
 * Return the full notebooks object.
 * e.g. { "Default": [...], "AI": [...] }
 *
 * @returns {Promise<Object>} notebooks map
 */
export async function getAllNotebooks() {
  try {
    const data = await _getStorageData();
    return data.notebooks || {};
  } catch (error) {
    console.error("[storage] getAllNotebooks failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 3. getNotes
// ─────────────────────────────────────────────

/**
 * Return the array of notes for a given notebook.
 * Returns an empty array if the notebook does not exist.
 *
 * @param {string} notebookName — name of the notebook
 * @returns {Promise<Array>} notes array
 */
export async function getNotes(notebookName) {
  try {
    const notebooks = await getAllNotebooks();
    return notebooks[notebookName] || [];
  } catch (error) {
    console.error("[storage] getNotes failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 4. addNote
// ─────────────────────────────────────────────

/**
 * Append a note to the specified notebook.
 *
 * The noteObject **must** contain every required field:
 *   id, type, content, source_url, source_title, created_at, notebook
 *
 * @param {Object} noteObject — the note to add
 * @returns {Promise<void>}
 * @throws {Error} if a required field is missing or notebook does not exist
 */
export async function addNote(noteObject) {
  try {
    // ── validate required fields ──
    for (const field of REQUIRED_NOTE_FIELDS) {
      if (noteObject[field] === undefined || noteObject[field] === null) {
        throw new Error(`addNote: missing required field "${field}"`);
      }
    }

    // ── default optional hierarchy fields ──
    if (noteObject.parentId === undefined) noteObject.parentId = null;
    if (noteObject.order === undefined) noteObject.order = 0;
    if (noteObject.collapsed === undefined) noteObject.collapsed = false;

    const data = await _getStorageData();
    const notebooks = data.notebooks || {};
    const target = noteObject.notebook;

    if (!notebooks[target]) {
      throw new Error(`addNote: notebook "${target}" does not exist`);
    }

    notebooks[target].push(noteObject);
    await _setStorageData({ notebooks });
    console.log(`[storage] Note ${noteObject.id} added to "${target}".`);
  } catch (error) {
    console.error("[storage] addNote failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 5. deleteNote
// ─────────────────────────────────────────────

/**
 * Remove a note by its id from the given notebook.
 *
 * @param {string} noteId       — the note's unique id
 * @param {string} notebookName — the notebook that contains the note
 * @returns {Promise<void>}
 * @throws {Error} if the note is not found in the notebook
 */
export async function deleteNote(noteId, notebookName) {
  try {
    const data = await _getStorageData();
    const notebooks = data.notebooks || {};

    if (!notebooks[notebookName]) {
      throw new Error(`deleteNote: notebook "${notebookName}" does not exist`);
    }

    const notes = notebooks[notebookName];
    const index = notes.findIndex((n) => n.id === noteId);

    if (index === -1) {
      throw new Error(
        `deleteNote: note "${noteId}" not found in "${notebookName}"`
      );
    }

    // Promote children to top-level when deleting a parent
    for (const note of notes) {
      if (note.parentId === noteId) {
        note.parentId = null;
      }
    }

    notes.splice(index, 1);
    await _setStorageData({ notebooks });
    console.log(
      `[storage] Note ${noteId} deleted from "${notebookName}".`
    );
  } catch (error) {
    console.error("[storage] deleteNote failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 6. createNotebook
// ─────────────────────────────────────────────

/**
 * Create a new, empty notebook.
 *
 * Validates:
 *  - name is a non-empty string
 *  - no existing notebook matches (case-insensitive)
 *
 * @param {string} name — desired notebook name
 * @returns {Promise<string>} the created notebook name
 * @throws {Error} if name is invalid or a duplicate exists
 */
export async function createNotebook(name) {
  try {
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      throw new Error("createNotebook: name must be a non-empty string");
    }

    const trimmed = name.trim();
    const data = await _getStorageData();
    const notebooks = data.notebooks || {};

    // Case-insensitive duplicate check
    const duplicate = Object.keys(notebooks).find(
      (key) => key.toLowerCase() === trimmed.toLowerCase()
    );

    if (duplicate) {
      throw new Error(
        `createNotebook: a notebook named "${duplicate}" already exists`
      );
    }

    notebooks[trimmed] = [];
    await _setStorageData({ notebooks });
    console.log(`[storage] Notebook "${trimmed}" created.`);
    return trimmed;
  } catch (error) {
    console.error("[storage] createNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 7. deleteNotebook
// ─────────────────────────────────────────────

/**
 * Delete a notebook.  The "Default" notebook can never be deleted.
 *
 * All notes in the deleted notebook are moved to "Default" before removal.
 *
 * @param {string} name — notebook to delete
 * @returns {Promise<void>}
 * @throws {Error} if attempting to delete "Default" or notebook doesn't exist
 */
export async function deleteNotebook(name) {
  try {
    if (name === "Default") {
      throw new Error('deleteNotebook: cannot delete the "Default" notebook');
    }

    const data = await _getStorageData();
    const notebooks = data.notebooks || {};

    if (!notebooks[name]) {
      throw new Error(`deleteNotebook: notebook "${name}" does not exist`);
    }

    // Move orphaned notes into Default
    const orphanedNotes = notebooks[name];
    if (orphanedNotes.length > 0) {
      // Update each note's notebook field to "Default"
      for (const note of orphanedNotes) {
        note.notebook = "Default";
      }
      notebooks["Default"] = notebooks["Default"].concat(orphanedNotes);
      console.log(
        `[storage] Moved ${orphanedNotes.length} note(s) from "${name}" to "Default".`
      );
    }

    delete notebooks[name];

    // If the deleted notebook was active, fall back to Default
    const update = { notebooks };
    if (data.activeNotebook === name) {
      update.activeNotebook = "Default";
    }

    await _setStorageData(update);
    console.log(`[storage] Notebook "${name}" deleted.`);
  } catch (error) {
    console.error("[storage] deleteNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 8. setActiveNotebook
// ─────────────────────────────────────────────

/**
 * Set the active (currently selected) notebook.
 *
 * @param {string} name — must be an existing notebook
 * @returns {Promise<void>}
 * @throws {Error} if the notebook does not exist
 */
export async function setActiveNotebook(name) {
  try {
    const notebooks = await getAllNotebooks();

    if (!notebooks[name]) {
      throw new Error(
        `setActiveNotebook: notebook "${name}" does not exist`
      );
    }

    await _setStorageData({ activeNotebook: name });
    console.log(`[storage] Active notebook set to "${name}".`);
  } catch (error) {
    console.error("[storage] setActiveNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 9. getActiveNotebook
// ─────────────────────────────────────────────

/**
 * Return the name of the currently active notebook.
 * Falls back to "Default" if nothing is stored.
 *
 * @returns {Promise<string>} active notebook name
 */
export async function getActiveNotebook() {
  try {
    const data = await _getStorageData();
    return data.activeNotebook || "Default";
  } catch (error) {
    console.error("[storage] getActiveNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 10. appendToNote
// ─────────────────────────────────────────────

/**
 * Append text to an existing note's content.
 *
 * @param {string} noteId       — the note's unique id
 * @param {string} notebookName — the notebook that contains the note
 * @param {string} appendText   — text to append to the note's content
 * @returns {Promise<boolean>} true on success
 * @throws {Error} if notebook or note not found
 */
export async function appendToNote(noteId, notebookName, appendText) {
  try {
    const data = await _getStorageData();
    const notebooks = data.notebooks || {};
    const notes = notebooks[notebookName];

    if (!notes) {
      throw new Error(`appendToNote: notebook "${notebookName}" not found`);
    }

    const noteIndex = notes.findIndex((n) => n.id === noteId);

    if (noteIndex === -1) {
      throw new Error(
        `appendToNote: note "${noteId}" not found in "${notebookName}"`
      );
    }

    notebooks[notebookName][noteIndex].content += appendText;
    await _setStorageData({ notebooks });
    console.log(
      `[storage] Appended text to note ${noteId} in "${notebookName}".`
    );
    return true;
  } catch (error) {
    console.error("[storage] appendToNote failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 11. updateNoteFields
// ─────────────────────────────────────────────

/**
 * Update specific fields on an existing note (parentId, order, collapsed, etc.).
 *
 * @param {string} noteId       — the note's unique id
 * @param {string} notebookName — the notebook containing the note
 * @param {Object} fields       — key/value pairs to merge onto the note
 * @returns {Promise<boolean>} true on success
 * @throws {Error} if notebook or note not found
 */
export async function updateNoteFields(noteId, notebookName, fields) {
  try {
    const data = await _getStorageData();
    const notebooks = data.notebooks || {};
    const notes = notebooks[notebookName];

    if (!notes) {
      throw new Error(`updateNoteFields: notebook "${notebookName}" not found`);
    }

    const noteIndex = notes.findIndex((n) => n.id === noteId);
    if (noteIndex === -1) {
      throw new Error(
        `updateNoteFields: note "${noteId}" not found in "${notebookName}"`
      );
    }

    Object.assign(notebooks[notebookName][noteIndex], fields);
    await _setStorageData({ notebooks });
    return true;
  } catch (error) {
    console.error("[storage] updateNoteFields failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 12. reorderNotes
// ─────────────────────────────────────────────

/**
 * Bulk-update parentId and order for multiple notes in a notebook.
 * Each entry in `updates` is { noteId, parentId, order }.
 *
 * @param {string} notebookName
 * @param {Array<{noteId:string, parentId:string|null, order:number}>} updates
 * @returns {Promise<boolean>}
 */
export async function reorderNotes(notebookName, updates) {
  try {
    const data = await _getStorageData();
    const notebooks = data.notebooks || {};
    const notes = notebooks[notebookName];

    if (!notes) {
      throw new Error(`reorderNotes: notebook "${notebookName}" not found`);
    }

    for (const u of updates) {
      const note = notes.find((n) => n.id === u.noteId);
      if (note) {
        note.parentId = u.parentId;
        note.order = u.order;
      }
    }

    await _setStorageData({ notebooks });
    return true;
  } catch (error) {
    console.error("[storage] reorderNotes failed:", error);
    throw error;
  }
}
