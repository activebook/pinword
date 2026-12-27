# D-006: Direct-Manipulation Callouts, Local Upload & Reasoning Defaults

Status: Accepted · Date: 2026-12-27

## Decision

Keep **hover-to-preview** on pins and rail callouts paired with **in-place click-to-Save/Unsave** (first click in Quiz Mode reveals). Show saved state on rail callouts solely via a small green dot, and render the right-edge Listen button strictly on `:hover` over that dot's slot. Pause playing `<video>` elements immediately on capture trigger (resuming only if Pinword paused them). Support local images through `viewer.html?mode=upload` (`<input type="file">`, no drag-and-drop). Upgrade default models to `gemini-flash-latest` and `gpt-6-luna` with `thinkingEffort: "default"` (omitting thinking params unless chosen) and omitting `temperature` during active OpenAI reasoning.

## Why

- Hovering is higher-frequency than saving; clicking directly in place eliminates fly-over hijacks caused by moving toward a distant Save button.
- Strictly `:hover`-only visibility avoids sticky `:focus-within` speaker icons after clicks, and replacing the dot preserves tight callout width.
- Opening `viewer.html?mode=upload` in a tab prevents macOS Chrome from closing the popup when the native file picker steals focus, without needing `file://*/*`.
- Omitting thinking params at `default` keeps non-reasoning models working while preventing `400` errors on reasoning models.

## Rejected

- **Click-to-select-only canvas:** Added repetitive friction to the highest-frequency browsing action.
- **Inline bookmark icon on rail callouts:** Visual clutter inside narrow floating pills.
- **Drag-and-drop / `file://*/*` permissions:** Unwanted UX surface and manual Chrome flag burden.
- **`DOMParser` / `innerHTML` for YouTube SVG injection:** Blocked by YouTube's Trusted Types CSP.

## Open

- Monitor OpenAI/Gemini reasoning parameter evolution across future rolling model aliases.
