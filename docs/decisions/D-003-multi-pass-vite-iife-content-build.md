# D-003: Multi-Pass Vite Build with IIFE Content Script

Status: Accepted · Date: 2026-12-25

## Decision

Bundle SceneLex using a programmatic three-pass Vite script (`scripts/build.mjs`): HTML entries (`popup.html`, `demo.html`), ESM service worker (`background.js`), and a single self-contained IIFE content script (`content.js`).

## Why

- Chrome MV3 content scripts declared in `manifest.json` execute as classic scripts and reject top-level ESM `import`/`export` statements.
- A programmatic Vite script avoids third-party extension bundler lock-in and stays minimal, fast, and directly verifiable with post-build assertions.
- Sharing `src/core/` across all three passes guarantees identical schemas and layout logic everywhere.

## Rejected

- **CRXJS / external MV3 plugin:** Extra dependency surface and periodic Vite major-version breakage.
- **ESM dynamic-import wrapper for content script:** Adds unnecessary `web_accessible_resources` exposure and loader boilerplate.

## Open

- Revisit code splitting only if `content.js` bundle size becomes noticeable during page loads.
