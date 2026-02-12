# AI Smart Notes — Chrome Extension

A Chrome Extension (Manifest V3) that lets you right-click selected text on any webpage and save it as structured notes organized into notebooks. Capture, organize, review, and export web content for studying, research, or personal reference.

## What It Does

AI Smart Notes turns your browser into a note-taking tool. Select any text on a webpage, right-click to save it as a note (with type: heading, bullet, paragraph, highlight, bold, comment, or flowchart), and organize notes into notebooks. Export your notes as printable study sheets, ruled notebook pages, or A4 documents — or view them in a floating sidebar panel without leaving the page.

## Installation

1. **Clone or download** the repository:
   ```bash
   git clone <repo-url>
   cd AiSmartNotes
   ```

2. **Download Mermaid.js** (required for flowchart rendering):
   ```bash
   curl -L -o libs/mermaid.min.js https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js
   ```
   Or manually download from [mermaid-js CDN](https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js) and place it in the `libs/` folder.

3. **Add an icon** (optional): Place a 128x128 PNG named `icon128.png` in the project root.

4. **Load in Chrome**:
   - Open `chrome://extensions/`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked**
   - Select the `AiSmartNotes` folder
   - The extension icon should appear in your toolbar

## How to Use

### Save a Note (Right-Click Workflow)
1. Select any text on a webpage
2. Right-click to open the context menu
3. Choose a note type:
   - **Save as Note** — plain text note
   - **Save as Heading** — marks text as a heading
   - **Save as Bullet Point** — bullet-style note
   - **Save as Paragraph** — paragraph block
   - **Highlight Text** — highlighted note
   - **Save as Bold Note** — bold-styled note
   - **Convert to Flowchart** — converts procedural text to a Mermaid.js diagram
   - **Add Personal Comment** — attach your own comment to the selected text
   - **Append to Existing Note** — append selected text to a previously saved note
   - **Save to Notebook →** — save directly to a specific notebook (submenu)

### Create a Notebook
- Open the extension popup (click the toolbar icon)
- Use the dropdown and select "New Notebook", or click the **＋** button
- Enter a name — the notebook is created and activated

### Open the Study Panel
- Click **Open Panel** in the popup's bottom bar
- A floating sidebar appears on the right side of the page
- View notes, see which notes came from the current page, and add quick notes
- Close it with the **✕** button

### Generate a Flowchart
- Select procedural text (e.g. "Step 1: Do this. Step 2: Do that.")
- Right-click → **Convert to Flowchart**
- Open the popup and click the flowchart note card to render the diagram

### Export Notes
- Open the popup and choose a layout from the export dropdown:
  - **A4 Layout** — clean print-ready document
  - **Ruled Notebook** — styled like notebook paper
  - **Study Sheet** — organized by note type with sections for topics, key points, details, and review questions
- Click **Export** to open in a new tab, then **Print / Save PDF**

## Project Structure

```
AiSmartNotes/
├── manifest.json              # Extension manifest (Manifest V3)
├── icon128.png                # Extension icon (add manually)
├── README.md                  # This file
│
├── background/
│   └── service-worker.js      # Background brain: install, context menus,
│                               #   message routing, badge feedback
│
├── content/
│   └── content-script.js      # Page-level: panel injection, comment prompt,
│                               #   append picker, message forwarding
│
├── popup/
│   ├── popup.html             # Popup UI structure
│   ├── popup.css              # Dark theme styles, animations
│   └── popup.js               # Popup logic: notebooks, notes, search,
│                               #   export, flowchart rendering
│
├── panel/
│   ├── panel.html             # Floating sidebar panel structure
│   ├── panel.css              # Panel styles (scoped for iframe)
│   └── panel.js               # Panel logic: notes display, quick add
│
├── modules/
│   ├── storage.js             # chrome.storage.local CRUD operations
│   ├── notebooks.js           # Thin wrapper for notebook management
│   ├── context-menu.js        # (reserved for future use)
│   └── flowchart.js           # Text-to-Mermaid.js flowchart converter
│
└── libs/
    ├── README.txt             # Instructions for mermaid.min.js download
    └── mermaid.min.js         # Mermaid.js library (download manually)
```

## Architecture Decisions

### Why Manifest V3
Manifest V3 is Chrome's current standard for extensions. It uses service workers instead of persistent background pages, improving memory and security. MV2 is deprecated and new submissions require MV3.

### Why Plain JS (No Frameworks)
Chrome extension popups and panels are lightweight by nature. Using React, Vue, or similar frameworks would add unnecessary bundle size and build complexity. Plain JS with ES modules keeps the extension fast, simple to debug, and dependency-free (besides Mermaid.js for diagrams).

### Why chrome.storage.local
`chrome.storage.local` persists data across browser sessions without requiring a backend server. It's the standard Chrome extension storage API, works offline, and integrates natively with the extension lifecycle. `localStorage` is not available in service workers.

### Communication Architecture
- **Popup ↔ Service Worker**: `chrome.runtime.sendMessage` / `chrome.runtime.onMessage` — standard message passing for requesting data and receiving responses.
- **Service Worker → Content Script**: `chrome.tabs.sendMessage(tabId, ...)` — sends targeted messages to a specific tab's content script.
- **Content Script ↔ Panel (iframe)**: `window.postMessage` / `window.addEventListener('message')` — cross-document messaging, since the panel iframe runs in a different document context but under the same `chrome-extension://` origin.

### Panel Iframe Approach
The study panel is injected as an iframe on the host page, which provides full DOM isolation. The panel's styles and scripts cannot conflict with the host page's content. Because the iframe src is a `chrome-extension://` URL, `chrome.runtime.sendMessage` works natively inside it — no proxying needed.

## Known MVP Limitations

1. **No sync across devices** — Notes are stored locally only. `chrome.storage.sync` could enable cross-device sync but has a 100KB quota.
2. **No note editing** — Notes can be deleted or appended to, but not edited in place. A future version could add inline editing.
3. **No rich text** — All note content is plain text. HTML or Markdown rendering in notes would improve readability.
4. **Comment prompt uses `window.prompt`** — The "Add Personal Comment" action uses the browser's native prompt dialog, which is functional but not styled. A custom overlay modal would be a better UX.
5. **No keyboard shortcuts** — All actions require mouse interaction. `chrome.commands` could add hotkeys for common actions.

## Keyboard Shortcuts

Currently none. A future update can register shortcuts via the `commands` key in `manifest.json`, e.g.:
- `Ctrl+Shift+S` — Save selection as note
- `Ctrl+Shift+P` — Toggle panel

## Testing Checklist

- [ ] Extension loads without errors in `chrome://extensions`
- [ ] Right-click context menu appears when text is selected
- [ ] Notes save correctly and appear in the popup
- [ ] Notebook creation, switching, and deletion work
- [ ] Panel opens via popup button and shows notes
- [ ] Quick add in panel saves a note and refreshes
- [ ] Export generates correct HTML for all 3 layouts (A4, Ruled, Study)
- [ ] Flowchart note renders a Mermaid diagram when clicked
