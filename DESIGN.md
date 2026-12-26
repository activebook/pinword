# Design & UX Contract

> Last verified: 2026-12-26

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
          └─ otherwise → Lightbox Open (auto-pauses active <video>)
  → Quiz Mode (masks pin terms as "?"; click or toggle reveals)
  → Closed (Esc / backdrop click; resumes paused <video>; exact scroll preserved)
```

## Surface Anatomy

### 1. Corner Status Pill (bottom-right, Shadow DOM)
- Non-blocking, compact pill (`max-width: 340px`, `border-radius: 14px`) showing captured thumbnail (`44×32px`), concise status text, and action/cancel controls.
- Never uses `alert()` or steals focus while processing.

### 2. Two-Zone Editorial Lightbox (centered modal, Shadow DOM)
- **Mount-once, patch-in-place:** The modal, backdrop, image, and fade animation mount once per open. Pin hover/click, arrow keys, Quiz toggle, summary toggle, and Save mutate classes and text in-place so the screen never flashes.
- **Top bar:** CEFR level switcher (`A1`–`C2`), fixed 1-line scene summary pill (click to open floating **Bilingual Scene Brief popover** showing full Target + Native descriptions and `Listen` audio without shifting layout), optional `Keep` star toggle, `Quiz` toggle (`Q`), close button (`Esc` / `×`).
- **Left Diagram Pane:** Centered unobstructed image with numbered target dots (`1`..`N`) and active bounding-box outline only—**zero word pills over the image**. Surrounding word callout cards sit cleanly in balanced left/right rails (up to `256 px` wide, 2-line wrap to avoid clipping) connected by non-crossing **dual-stroke** SVG elbow leader lines (dark casing halo + off-white core when inactive, amber when active, D-004), falling back to a horizontal chip tray below the image on narrow viewports.
- **Right Active Word Card (`340px`):** Term, IPA, `Listen` (`window.speechSynthesis`), native translation, CEFR + category badges, contextual example sentence with highlighted target term, optional YouTube timestamp link, `Save to Deck` toggle, and `Prev / Next` controls.

### 3. Keyboard Controls (Lightbox Open)
- `ArrowLeft` / `ArrowRight`: cycle active pin
- `Space`: pronounce active term via Web Speech API
- `Q`: toggle Quiz Mode
- `Esc`: close lightbox and resume paused video if applicable

### 4. Toolbar Popup (420 px)
- Quick actions: **Try Sample Scene** (opens lightbox on active tab, or `demo.html?mode=open` on restricted tabs) and **Select Area**.
- **History tab:** locally cached scenes with thumbnails, domain/pin count/relative time, `Keep` star protection, delete / `Clear unstarred`, live storage usage, and one-click reopen into the full Lightbox (`demo.html?history=<hash>` fallback on restricted tabs).
- **Deck tab:** saved cards with cropped thumbnails, audio, delete, Export JSON, Import JSON (idempotent merge summary), Export Anki TSV.
- **Settings tab:** Provider (`Gemini` / `OpenAI-Compatible`), per-provider API keys/base URLs/models, fixed 10-language target/native dropdowns, default CEFR level, reveal behavior, YouTube button toggle, and local history privacy toggle.

## Visual Tokens

- Surface canvas: `#0f172a` (slate-950) / `#1e293b` (slate-800) with crisp `rgba(148,163,184,0.22)` hairlines.
- Primary accent: `#6366f1` (indigo-500) for active controls and selection outlines.
- Active highlight: `#f59e0b` (amber-500) for focused pin anchors, Quiz markers, and saved state.
- Text: `#f8fafc` primary, `#cbd5e1` secondary, `#94a3b8` muted.
- Typography: system UI sans-serif stack for instant load and zero external font requests.
