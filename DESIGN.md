# Design & UX Contract

> Last verified: 2026-12-25

SceneLex preserves reading and watching flow by avoiding the Chrome Side Panel entirely (D-002). Active learning happens inside a centered Shadow DOM Lightbox; administration and deck review live in the toolbar popup.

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

### 2. Two-Zone Lightbox (centered modal, Shadow DOM)
- **Top bar:** CEFR level switcher (`A1`–`C2`), one-line scene summary pill (click to toggle Target ↔ Native language), `Quiz` toggle (`Q`), close button (`Esc` / `×`).
- **Left Hero Canvas (~68% width):** Shrink-wrapped image stage with subtle hover/active bounding-box outline, SVG leader lines rendered only when collision relaxation moves a pill off its anchor, and short target-language pills (`solveLabelLayout` guarantees viewport clamping and pairwise AABB repulsion).
- **Right Active Word Card (~32% width):** Term, IPA, `Listen` (`window.speechSynthesis`), native translation, CEFR + category badges, contextual example sentence, optional YouTube timestamp link, `Save to Deck` toggle, and `Prev / Next` controls.

### 3. Keyboard Controls (Lightbox Open)
- `ArrowLeft` / `ArrowRight`: cycle active pin
- `Space`: pronounce active term via Web Speech API
- `Q`: toggle Quiz Mode
- `Esc`: close lightbox and resume paused video if applicable

### 4. Toolbar Popup (420 px)
- Quick actions: **Try Sample Scene** (opens lightbox on active tab, or `demo.html?mode=open` on restricted tabs) and **Select Area**.
- **Deck tab:** saved cards with cropped thumbnails, audio, delete, Export JSON, Import JSON (idempotent merge summary), Export Anki TSV.
- **Settings tab:** Provider (`Gemini` / `OpenAI-Compatible`), masked API key with local-only notice, model & base URL, target/native languages, default CEFR level, reveal behavior.

## Visual Tokens

- Surface canvas: `#0f172a` (slate-950) / `#1e293b` (slate-800) with crisp `rgba(148,163,184,0.22)` hairlines.
- Primary accent: `#6366f1` (indigo-500) for active controls and selection outlines.
- Active highlight: `#f59e0b` (amber-500) for focused pin anchors, Quiz markers, and saved state.
- Text: `#f8fafc` primary, `#cbd5e1` secondary, `#94a3b8` muted.
- Typography: system UI sans-serif stack for instant load and zero external font requests.
