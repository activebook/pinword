# Architecture

> Last verified: 2026-12-27

Pinword separates a framework-agnostic pure TypeScript core from a thin Chrome Manifest V3 extension shell (D-001).

## Module Boundaries

| Directory | Responsibility | Allowed Dependencies |
| :--- | :--- | :--- |
| `src/core/` | Zod schemas, prompt builder, box normalizer, IoU deduper, label layout solver, attention-aware reveal logic, VLM provider adapters, JSON/Anki export, cache hashing, bundled sample scene | `zod`, standard Web/ES2022 APIs (`fetch`, `crypto.subtle`) |
| `src/extension/` | MV3 service worker, message types, `chrome.storage.local` settings, IndexedDB store, `OffscreenCanvas` image ops, content-script capture & Shadow DOM UI, popup & viewer pages | `src/core/`, `chrome.*`, DOM |
| `tests/` | Vitest unit tests covering `src/core/` | `src/core/`, `vitest` |

## Data Flow

```text
Trigger (Context Menu / YouTube Button / Hotkey / Upload Image)
  → Capture (URL | Video Frame | Region Rect | Local Data URL)
  → Corner Status Pill (instant <100 ms thumbnail receipt)
  → MV3 Service Worker (Image decode/resize ≤1024 px JPEG + SHA-256 hash)
  → IndexedDB Cache Lookup (imageHash + targetLang + nativeLang + cefrLevel + maxItems)
  → On miss: VLM Provider Adapter (Gemini | OpenAI-compatible) → Zod parse → Normalize & Dedupe
  → Attention Check (idle/unscrolled → auto-open | active/scrolled → Ready pill)
  → Shadow DOM Lightbox (ResizeObserver → solveSurroundingCallouts → Pins + Word Dock + TTS + Quiz)
  → Save/Unsave Card → Crop thumbnail → IndexedDB (`cards` store) → Export JSON / Anki TSV
```

## Capture Cascades (D-002)

1. **Static images:** Tier 1 (`info.srcUrl` fetched via MV3 `host_permissions`) → Tier 2 (`document.elementsFromPoint(x, y)` recovering occluded `<img>` or CSS `background-image`) → Tier 3 (`captureVisibleTab` crop fallback on CORS/403/`blob:`).
2. **Video frames:** Method A (`canvas.drawImage(video)` for pure UI-free decoded frames + YouTube `.ytp-caption-segment` context + `currentTime`) → Method B (`captureVisibleTab` cropped to `video.getBoundingClientRect() * devicePixelRatio` on tainted canvas) → `isLikelyBlackFrame()` guard for DRM.
3. **Region selection:** Custom Shadow DOM crosshair drag (`>= 24×24 px`) → remove overlay → await `2× requestAnimationFrame()` → `captureVisibleTab` → `OffscreenCanvas` DPR crop.
4. **Local images (D-006):** `viewer.html?mode=upload` uses a standard `<input type="file" accept="image/*">` (no drag-and-drop, no `file://` permission) → `FileReader.readAsDataURL()` → `ANALYZE_DATA_URL` → stored as binary JPEG `Blob` in `history` under `pinword://local-image`.

## Storage & Privacy

- `chrome.storage.local`: validated `ExtensionSettings` (provider, API keys, base URLs, models, `thinkingEffort`, languages, CEFR level, `maxItems`, reveal mode, `theme`, `youtubeButtonEnabled`, `saveHistory`).
- `IndexedDB` (`PinwordDB`, version 2, D-004):
  - `analyses`: LRU-capped cache (50 entries) keyed by `computeCacheKey()` (including `maxItems`).
  - `history`: binary JPEG scene `Blob` + thumbnail `Blob` keyed by `imageHash`, storing per-level/language `variants` (100-entry LRU; controlled by `settings.saveHistory`).
  - `cards`: saved `SavedCard` flashcards with cropped JPEG thumbnails (`<= 280 px` wide); `SAVE_CARD` deduplicates idempotently via `semanticCardKey()`.
- All readwrite IndexedDB transactions await `txComplete(tx)` (`tx.oncomplete`) before closing the database handle.
- No remote telemetry, no backend proxy, and no key interpolation in error diagnostics.

## Build Pipeline (D-003)

`scripts/build.mjs` runs a three-pass programmatic Vite build:
1. Pass 1 (`emptyOutDir: true`): emits `dist/popup.html` and `dist/viewer.html`.
2. Pass 2 (`emptyOutDir: false`): bundles `src/extension/background.ts` as single ESM `dist/background.js`.
3. Pass 3 (`emptyOutDir: false`): bundles `src/extension/content/index.ts` as self-contained IIFE `dist/content.js` (inlining `public/icons/icon_youtube.svg?raw`).
4. Copies `public/manifest.json` and generated PNG icons (`public/icons/icon{16,32,48,128}.png`) into `dist/`, and asserts `dist/content.js` has no top-level ESM syntax.
