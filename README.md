# Pinword

**Pinword** is a local-first Chrome extension (Manifest V3) that turns web images, news photographs, screenshots, and paused HTML5/YouTube video frames into interactive, pinned vocabulary cards tailored to your target language and CEFR level.

## Features

- **Right-click image or video capture:** Works on standard `<img>` elements, overlaid news photos, CSS backgrounds, HTML5 `<video>`, and YouTube (control-bar pin button, hotkey, or double right-click).
- **Area selection tool:** Drag a rectangle around any region on screen with `Alt+Shift+L` or the context menu.
- **Frameless floating overlay:** Non-blocking corner status pill with attention-aware reveal over a softly dimmed webpage—clean dots on the photo, surrounding word pills, flat inline translation strip, and a compact bottom word dock.
- **Interactive learning:** Collision-free vocabulary pins, hover bounding boxes, `speechSynthesis` pronunciation, Quiz Mode (`?` masks), CEFR level switcher, and contextual example sentences.
- **Local-first & BYOK:** Bring your own Gemini or OpenAI-compatible API key. Settings and saved flashcards stay locally in your browser with idempotent JSON backup/restore and Anki TSV export.
- **Zero-key starter scene:** Seeds an illustrated café scene at the bottom (oldest) of **History** on first run so you can open and explore immediately (and delete it anytime).

## Build & Install (Unpacked)

1. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the `dist/` folder inside this repository.

## Quick Usage

- Click the **Pinword** toolbar icon → **History** → click the starter café scene to explore immediately.
- Open **Settings** in the popup to paste a Gemini or OpenAI-compatible API key and pick your target language, native language, and CEFR level (`A1`–`C2`).
- Right-click anywhere on an image, video, or page → **Pin vocabulary from this image** (single top-level context menu item; detects images, overlays, videos, or falls back to region drag).
- On YouTube, click the pin icon in the player control bar or press `Alt+Shift+V` (`⌥⇧V` on macOS).
- Press `Alt+Shift+L` (`⌥⇧L` on macOS) or click **Select Area** in the popup to drag-select any screen region.
- Use the Sun/Moon toggle in the popup header (or **Settings → Appearance**) to switch between **Dark**, **Light**, and **System** themes.

## Development

```bash
npm run verify   # runs typecheck, Vitest unit tests, Vite build, and doc checks
```
