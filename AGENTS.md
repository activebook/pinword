# SceneLex

> Last verified: 2026-12-25

Chrome Manifest V3 extension that pins vocabulary words directly onto real-world images, news photographs, screenshots, and paused HTML5/YouTube video frames using a BYOK Vision-Language Model (VLM).

## Intent

Help language learners acquire situated vocabulary directly from the web imagery and videos they already browse, without leaving their reading flow, creating an account, or paying for a hosted backend.

## Commands

- `npm install` — install dependencies
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm test` — run Vitest unit suite (`vitest run`)
- `npm run build` — multi-pass Vite build into `dist/` (HTML, ESM background, IIFE content script, manifest, icons)
- `npm run verify` — run typecheck, tests, build, and doc checks together
- `bash .agents/skills/doc-reconcile/scripts/check.sh` — validate doc budgets, stamps, and links

## Invariants

- Local-first and BYOK only: no backend server, no embedded vendor API keys, never log or leak API keys in error messages.
- Strict boundary parsing: every VLM response, stored setting, and imported archive passes Zod validation before entering domain logic.
- Pure core isolation: `src/core/` must not import `chrome.*` APIs or touch the DOM.
- Content script isolation: all injected UI renders inside a Shadow DOM root with `:host { all: initial; }`, and `dist/content.js` must be a self-contained IIFE with zero top-level ESM `import`/`export`.
- Offline first-run: the bundled café sample scene must remain interactive with no API key configured.

## Pitfalls

- `captureVisibleTab()` provides no UI; always hide the selection overlay and await two `requestAnimationFrame()` ticks before capturing, and multiply CSS viewport rects by `window.devicePixelRatio`.
- On YouTube, single right-click opens YouTube's custom menu; support double right-click (`contexts: ["video"]`), a `.ytp-right-controls` button, and `Alt+Shift+V`.
- Always check `isLikelyBlackFrame()` after video/tab capture to report DRM-protected black frames clearly.

## Doc Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — module boundaries, capture cascade, storage, build pipeline
- [DESIGN.md](DESIGN.md) — UX state machine, Shadow DOM lightbox, pill states, visual tokens
- [README.md](README.md) — human quickstart and Chrome unpacked install
- [docs/decisions/](docs/decisions/D-001-local-first-byok-chrome-mv3.md) — durable architectural decisions
- [docs/specs/001-mvp-chrome-extension.md](docs/specs/001-mvp-chrome-extension.md) — MVP specification and acceptance criteria
