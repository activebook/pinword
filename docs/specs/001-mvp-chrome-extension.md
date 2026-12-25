# Spec 001: SceneLex MVP Unpacked Chrome MV3 Extension

Status: Ready for Sign-off

## Goal

Deliver a buildable, tested, visually verified unpacked Chrome Manifest V3 extension (`dist/`) providing local-first BYOK scene vocabulary pinning across web images, region selections, HTML5/YouTube video frames, and a zero-key bundled café sample scene.

## Scope

**In scope:**
- Pure core (`src/core/`): Zod schemas, prompt builder, box normalization/dedupe/label collision solver, attention-aware reveal state machine, Gemini + OpenAI-compatible VLM adapters, SHA-256 cache hashing, JSON export/import (idempotent merge), Anki TSV export, bundled SVG sample scene.
- MV3 shell (`src/extension/`): context menus (`image`, `video`, `page`), hotkeys (`Alt+Shift+L`, `Alt+Shift+V`), 3-tier image capture, video frame extraction + YouTube control-bar button, `chrome.storage.local` settings, IndexedDB cache & deck, Shadow DOM status pill + two-zone Lightbox (Quiz Mode, TTS, CEFR switcher), popup Deck/Settings UI, standalone `demo.html`.
- Unit tests (`tests/`) and headless Chrome visual checks of `demo.html` and `popup.html`.

**Out of scope:**
- Backend proxy, user accounts, cloud sync, billing, SM-2/FSRS scheduler UI, Chrome Web Store publishing.

## Acceptance Criteria

1. **AC-1:** WHEN external analysis JSON or export archives are parsed THEN THE SYSTEM SHALL validate all fields with Zod and reject malformed shapes without unsafe casts.
2. **AC-2:** WHEN Gemini (`0–1000`) or float (`0–1`) bounding boxes arrive THEN THE SYSTEM SHALL clamp to `[0, 1]`, drop degenerate/background boxes, deduplicate overlapping IoU or duplicate lemmas, and cap pin count.
3. **AC-3:** WHEN `solveLabelLayout` places up to 8 clustered pins THEN THE SYSTEM SHALL produce zero pairwise pill overlaps and clamp every pill inside canvas bounds.
4. **AC-4:** WHEN the VLM adapter encounters missing key, HTTP 401, HTTP 429, malformed JSON, or network failure THEN THE SYSTEM SHALL return typed `AppError` variants without exposing the API key.
5. **AC-5:** WHEN analysis completes under `attention_aware` mode THEN THE SYSTEM SHALL auto-open only if the user stayed idle (`|scrollDeltaPx| <= 120` and no click), otherwise show the Ready pill.
6. **AC-6:** WHEN cards are exported to JSON and re-imported twice THEN THE SYSTEM SHALL merge idempotently with zero duplicates, and Anki TSV output SHALL safely escape tabs/newlines.
7. **AC-7:** WHEN cache keys are computed THEN THE SYSTEM SHALL produce deterministic distinct keys across image hash, target language, native language, and CEFR level.
8. **AC-8:** WHEN opened with no API key configured THEN THE SYSTEM SHALL render the bundled 7-annotation café sample scene cleanly inside the Shadow DOM Lightbox and popup.

## Tasks

- [x] Bootstrap repo docs, decisions (`D-001`–`D-003`), and git repository
- [x] Configure `package.json`, `tsconfig.json`, `vitest.config.ts`, icons, `manifest.json`, and `scripts/build.mjs`
- [x] Implement pure core modules (`src/core/*`)
- [x] Implement MV3 extension shell (`src/extension/*`), popup, and `demo.html`
- [x] Write Vitest unit tests covering AC-1 through AC-8
- [ ] Run `npm run verify` and capture headless Chrome screenshots of Lightbox, Quiz Mode, and Popup
- [x] Deliver §5 evidence handoff for user sign-off

## Verification

- `npm run typecheck`
- `npm test`
- `npm run build`
- `bash .agents/skills/doc-reconcile/scripts/check.sh`
- Headless Chrome screenshots of `dist/demo.html?mode=open`, `dist/demo.html?mode=quiz`, `dist/popup.html`

## Sign-off

Pending user review.
