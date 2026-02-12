// ─────────────────────────────────────────────
// modules/flowchart.js — Text-to-Flowchart Converter
// Converts procedural/step-based text into Mermaid.js syntax
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// 1. hasSteps — detect procedural text
// ─────────────────────────────────────────────

/**
 * Check if text contains procedural step indicators.
 * Looks for patterns like "step 1", "1.", "First,", "Next,", etc.
 * Requires at least 2 step indicators to return true.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasSteps(text) {
  if (!text || typeof text !== "string") return false;

  const lower = text.toLowerCase();
  let stepCount = 0;

  // Pattern 1: "step 1", "step 2", etc.
  const stepMatches = lower.match(/step\s+\d+/gi);
  if (stepMatches) stepCount += stepMatches.length;

  // Pattern 2: Lines starting with "1.", "2.", "3."
  const numberedLines = text.match(/^\s*\d+\./gm);
  if (numberedLines) stepCount += numberedLines.length;

  // Pattern 3: "First", "Second", "Third" at start of sentence/line
  const ordinalMatches = lower.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)/gi);
  if (ordinalMatches) stepCount += ordinalMatches.length;

  // Pattern 4: "Next,", "Then,", "Finally," at sentence start
  const transitionMatches = lower.match(/(^|\.\s+)(next|then|finally),/gi);
  if (transitionMatches) stepCount += transitionMatches.length;

  return stepCount >= 2;
}

// ─────────────────────────────────────────────
// 2. extractSteps — extract and clean step strings
// ─────────────────────────────────────────────

/**
 * Extract individual step strings from procedural text.
 * Removes prefixes like "Step 1:", "1.", "First,", etc.
 * Returns clean array of step strings, capped at 10 steps.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function extractSteps(text) {
  if (!text || typeof text !== "string") return [];

  // Split by common delimiters (newlines, sentence breaks)
  let steps = text
    .split(/[\n.;]/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Clean each step
  steps = steps.map((step) => {
    let cleaned = step;

    // Remove "Step N:" prefix (case insensitive)
    cleaned = cleaned.replace(/^step\s+\d+\s*:\s*/i, "");

    // Remove leading numbers "1. ", "2. ", etc.
    cleaned = cleaned.replace(/^\d+\.\s*/, "");

    // Remove ordinal prefixes: "First,", "Second,", etc.
    cleaned = cleaned.replace(/^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth),?\s*/i, "");

    // Remove transition words: "Next,", "Then,", "Finally,"
    cleaned = cleaned.replace(/^(next|then|finally),?\s*/i, "");

    return cleaned.trim();
  });

  // Filter out empty strings and cap at 10
  steps = steps.filter(Boolean).slice(0, 10);

  return steps;
}

// ─────────────────────────────────────────────
// 3. buildMermaidCode — generate Mermaid flowchart
// ─────────────────────────────────────────────

/**
 * Build Mermaid flowchart LR syntax from step strings.
 * Format: flowchart LR with Start → steps → End.
 * Node IDs: A, B, C, ... Z
 *
 * @param {string[]} steps
 * @returns {string} Mermaid syntax
 */
export function buildMermaidCode(steps) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return "flowchart LR\n  A([Start]) --> Z([End])";
  }

  let mermaid = "flowchart LR\n";

  // Helper to escape special characters in labels
  const escapeLabel = (str) => {
    return str.replace(/"/g, "'").substring(0, 40);
  };

  // Start node
  mermaid += "  A([Start])";

  // If only one step
  if (steps.length === 1) {
    const label = escapeLabel(steps[0]);
    mermaid += ` --> B["${label}"]`;
    mermaid += ` --> Z([End])\n`;
    return mermaid;
  }

  // Multiple steps: A → B → C → ... → Z
  const nodeIds = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  
  for (let i = 0; i < steps.length; i++) {
    const currentId = nodeIds[i + 1]; // Start from B (A is Start)
    const label = escapeLabel(steps[i]);
    mermaid += ` --> ${currentId}["${label}"]`;
  }

  // End node
  mermaid += ` --> Z([End])\n`;

  return mermaid;
}

// ─────────────────────────────────────────────
// 4. textToFlowchart — convenience wrapper
// ─────────────────────────────────────────────

/**
 * Convert procedural text to Mermaid flowchart code.
 * Returns null if text doesn't contain steps.
 *
 * @param {string} text
 * @returns {string|null} Mermaid code or null
 */
export function textToFlowchart(text) {
  if (!hasSteps(text)) {
    return null;
  }

  const steps = extractSteps(text);
  return buildMermaidCode(steps);
}
