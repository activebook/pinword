# D-001: Local-First BYOK Chrome MV3 Extension

Status: Accepted · Date: 2026-12-25

## Decision

Build SceneLex MVP as a local-first Chrome Manifest V3 extension using Bring Your Own Key (BYOK) stored in `chrome.storage.local` and flashcards/cache stored in IndexedDB, with no backend server.

## Why

- Zero hosting cost, zero API credit liability, and zero user-photo persistence on third-party servers.
- Desktop Chrome users tolerate BYOK substantially better than mobile consumers, and MV3 `host_permissions` bypasses browser CORS restrictions for direct VLM calls.
- Pure TypeScript core (`src/core/`) behind a pluggable VLM adapter allows adding a hosted credit proxy or mobile shell later without rewriting domain logic.

## Rejected

- **Mobile-first BYOK app:** Poor consumer conversion for non-technical learners; higher build/store iteration friction.
- **Hosted backend proxy for MVP:** Requires auth, billing, rate limiting, and ongoing API spend before product validation.
- **`localStorage` for card storage:** ~5 MB synchronous limit chokes on cropped thumbnails.

## Open

- Whether to add an optional credit-capped proxy gateway or on-device model after validating learner retention.
