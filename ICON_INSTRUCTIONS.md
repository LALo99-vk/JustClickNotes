# Quick Setup Instructions

## 1. Add Extension Icon

The manifest requires `icon128.png`. You can:
- Create a 128x128 PNG icon, OR
- Use a placeholder: Create a simple colored square PNG
- Or temporarily comment out the "icons" section in manifest.json

## 2. Download Mermaid.js (for flowchart support)

Run this command in your terminal:
```bash
cd /Users/test/AiSmartNotes
curl -L https://cdn.jsdelivr.net/npm/mermaid/dist/mermaid.min.js -o libs/mermaid.min.js
```

Or download manually:
1. Visit: https://cdn.jsdelivr.net/npm/mermaid/dist/mermaid.min.js
2. Save as: `libs/mermaid.min.js`

## 3. Load Extension in Chrome

1. Open Chrome and go to: `chrome://extensions/`
2. Enable **"Developer mode"** (toggle in top-right)
3. Click **"Load unpacked"**
4. Select the folder: `/Users/test/AiSmartNotes`
5. The extension should appear in your extensions list

## 4. Test the Extension

1. **Right-click on any webpage** → You should see "AI Smart Notes" context menu items
2. **Select some text** → Right-click → Choose "📝 Save as Note"
3. **Click the extension icon** in Chrome toolbar → Popup should open showing your saved notes

## Troubleshooting

- **Extension won't load?** Check the browser console (chrome://extensions → click "Errors" or "Service worker")
- **Context menu not showing?** Make sure you right-click on selected text
- **Popup is blank?** Open DevTools on the popup (right-click extension icon → Inspect popup)
