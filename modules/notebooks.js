// ─────────────────────────────────────────────
// modules/notebooks.js — Notebook Management Layer
// Thin wrapper over storage.js for notebook-specific logic
// ─────────────────────────────────────────────

import {
  getAllNotebooks,
  createNotebook as storageCreateNotebook,
  deleteNotebook as storageDeleteNotebook,
  setActiveNotebook,
  getActiveNotebook,
} from "./storage.js";

// ─────────────────────────────────────────────
// 1. listNotebooks
// ─────────────────────────────────────────────

/**
 * Return an array of all notebook name strings.
 * e.g. ["Default", "AI", "Engineering"]
 *
 * @returns {Promise<string[]>} array of notebook names
 */
export async function listNotebooks() {
  try {
    const notebooks = await getAllNotebooks();
    return Object.keys(notebooks);
  } catch (error) {
    console.error("[notebooks] listNotebooks failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 2. createNotebook
// ─────────────────────────────────────────────

/**
 * Create a new notebook after trimming whitespace from the name.
 *
 * @param {string} name — desired notebook name
 * @returns {Promise<string>} the created notebook name (trimmed)
 */
export async function createNotebook(name) {
  try {
    const trimmed = (name || "").trim();
    const created = await storageCreateNotebook(trimmed);
    return created;
  } catch (error) {
    console.error("[notebooks] createNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 3. deleteNotebook
// ─────────────────────────────────────────────

/**
 * Delete a notebook. Notes inside are moved to "Default" by the storage layer.
 *
 * @param {string} name — notebook to delete
 * @returns {Promise<boolean>} true on success
 */
export async function deleteNotebook(name) {
  try {
    await storageDeleteNotebook(name);
    return true;
  } catch (error) {
    console.error("[notebooks] deleteNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 4. switchNotebook
// ─────────────────────────────────────────────

/**
 * Switch the active notebook.
 *
 * @param {string} name — notebook to switch to (must exist)
 * @returns {Promise<string>} the new active notebook name
 */
export async function switchNotebook(name) {
  try {
    await setActiveNotebook(name);
    return name;
  } catch (error) {
    console.error("[notebooks] switchNotebook failed:", error);
    throw error;
  }
}

// ─────────────────────────────────────────────
// 5. getActive
// ─────────────────────────────────────────────

/**
 * Return the name of the currently active notebook.
 *
 * @returns {Promise<string>} active notebook name
 */
export async function getActive() {
  try {
    return await getActiveNotebook();
  } catch (error) {
    console.error("[notebooks] getActive failed:", error);
    throw error;
  }
}
