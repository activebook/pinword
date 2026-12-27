# Design & UX Contract

> Last verified: 2026-12-27

Pinword preserves reading and watching flow by avoiding the Chrome Side Panel entirely (D-002). Active learning happens inside a centered Shadow DOM Lightbox; administration and deck review live in the toolbar popup.

## UX State Machine

```text
Idle
  → Capturing (instant corner pill with thumbnail <100 ms)
  → Processing (shimmer indicator, cancel ×)
     ├─ Error (inline pill: missing_key → "Add API key" + "Try sample scene";
     │         rate_limited/network → "Retry"; drm_protected → clear notice)
     └─ Success → Attention Check
          ├─ attention_aware & (|scrollDelta| > 120 px || userClicked) → Ready Pill ("N words ready · Open")
          ├─ pill_only → Ready Pill
          └─ otherwise → Lightbox Open (pauses playing <video> on capture trigger; preserves paused state)
  → Quiz Mode (masks pin terms as "?"; click or toggle reveals)
  → Closed (Esc / backdrop click; resumes <video> only if Pinword paused it; exact scroll preserved)
```

## Surface Anatomy

### 1. Corner Status Pill (bottom-right, Shadow DOM)
- Non-blocking, compact pill (`max-width: 340px`, `border-radius: 14px`) showing captured thumbnail (`44×32px`), concise status text, and action/cancel controls.
- Never uses `alert()` or steals focus while processing.

### 2. Frameless Floating Canvas (Shadow DOM, D-005)
- **Mount-once, patch-in-place (D-006):** Backdrop, image, SVG leader lines, dots, and rail cards mount once per open. **Hovering** a dot or rail callout immediately previews that word in the Bottom Word Dock; **clicking** a dot/callout toggles Save/Unsave right in place (first click in Quiz Mode reveals). Saved state on rail callouts is shown solely by the small green dot; hovering a rail callout temporarily replaces the green dot with a right-edge speaker button that hides immediately on mouse leave. Quiz toggle, inline brief toggle, and Save/Unsave mutate classes and text in-place with zero flash.
- **Translucent backdrop:** Soft frosted veil (`rgba(15, 23, 42, 0.46)`, `5 px` blur) keeping the underlying article subtly visible; clicking empty backdrop space closes the canvas.
- **Slim floating top bar (`min(840px, 92vw)`):** `[CEFR ▾]` · 1-line scene summary button (`▾`) · Quiz icon · Close icon. Clicking the summary reveals a **flat inline translation strip** (`max-height: 120px; overflow-y: auto`) directly beneath the bar for 1–2 sentence CEFR-calibrated target + native summaries plus speaker icon—never a floating popup. No `Cached`, `Keep`, `Setting:`, or source-title chrome.
- **Center diagram:** Unobstructed rounded photo with numbered dots (`1`..`N`) and active bounding-box highlight; dark-glass word callouts (up to `256 px` wide, 2-line wrap) float in balanced left/right rails connected by non-crossing **dual-stroke** SVG leader lines (dark casing halo + off-white core when inactive, amber when active, D-004). Narrow viewports use a chip tray below the photo.
- **Compact Bottom Word Dock (`min(840px, 92vw)`):** Replaces the tall right sidebar. Displays bold word, IPA, speaker icon (`window.speechSynthesis`), native translation, CEFR/pos badge, highlighted example sentence (plus optional YouTube timestamp), toggleable bookmark icon (`Save word` / `Remove saved word`, synced bidirectionally with IndexedDB `cards`), and chevron stepper (`‹ 1/N ›`).

### 3. Keyboard Controls (Canvas Open)
- `ArrowLeft` / `ArrowRight`: cycle active pin
- `Space`: pronounce active term via Web Speech API
- `S`: save or remove the active word
- `Q`: toggle Quiz Mode
- `Esc`: close canvas and resume paused video if applicable

### 4. Toolbar Popup (420 px)
- Single-row header: `Pinword` brand + **`Upload Image`** (opens `viewer.html?mode=upload` for local file picker) + **`Select Area` (`⌥⇧L` / `Alt+Shift+L`)**. Theme switching lives in Settings. The bundled sample café scene is seeded once into `History` as the oldest (bottom) item so users can open or delete it anytime—no separate demo page.
- **History tab:** locally cached scenes sorted newest-first (sample oldest) with thumbnails, domain/`Local image`/pin count/relative time, per-row trash icon with inline `✓`/`×` confirm, **`Clear`** multi-select mode (`Select all` + `Delete (N)`), live storage usage, and one-click reopen (`viewer.html?history=<hash>` fallback on restricted tabs).
- **Words tab:** saved words with cropped thumbnails, horizontal speaker & trash icon buttons with inline `✓`/`×` confirm, **`Clear`** multi-select mode (identical to History), Export JSON, Import JSON (idempotent merge summary), and Export Anki TSV.
- **Settings tab:** Provider (`Google Gemini` / `OpenAI-Compatible`), per-provider API keys/base URLs/models (defaulting to `gemini-flash-latest` / `gpt-6-luna`), `Thinking Effort` (`Default`, `Minimal / Off`, `Low`, `Medium`, `High`), fixed 10-language target/native dropdowns, default CEFR level, reveal behavior, `Max Words` (`3`–`12`, default `8`), `Appearance` (`Dark` / `Light` / `System`), YouTube button toggle (live-synced), local history privacy toggle, quiet shortcuts hint, and instant auto-save with a floating green `✓ Saved` tip.

## Visual Tokens

- Surface canvas: `#0f172a` (slate-950) / `#1e293b` (slate-800) with crisp `rgba(148,163,184,0.22)` hairlines.
- Primary accent: `#6366f1` (indigo-500) for active controls and selection outlines.
- Active highlight: `#f59e0b` (amber-500) for focused pin anchors and Quiz markers; `#4ade80` / `#16a34a` (green) for saved state.
- Text: `#f8fafc` primary, `#cbd5e1` secondary, `#94a3b8` muted.
- **3-row Zero-CLS grid (`1fr auto 1fr`):** Top bar grows upward, compact Bottom Word Dock (`min-height: 108px`) grows downward, and the center photo stays locked at 0 px vertical shift.
- **Themes:** Supports **System** (default), **Dark**, and **Light** across both popup and floating canvas (synced live via `chrome.storage.onChanged`).
