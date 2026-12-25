# D-002: Shadow DOM Lightbox & Three-Tier Capture Cascade

Status: Accepted · Date: 2026-12-25

## Decision

Render all in-page UI inside a Shadow DOM root using a bottom-right status pill transitioning (attention-aware) into a centered two-zone Lightbox. Acquire images via a 3-tier cascade (`info.srcUrl` → `elementsFromPoint` → `captureVisibleTab` region crop) and videos via `canvas.drawImage(video)` with `captureVisibleTab` fallback.

## Why

- Opening Chrome's Side Panel compresses reading layouts and crushes spatial pin overlays into a narrow column.
- News sites routinely wrap photos in transparent shields, CSS backgrounds, or protected URLs that defeat `contexts: ["image"]` alone.
- `canvas.drawImage(video)` yields UI-free decoded YouTube MSE frames and avoids tainting on standard non-DRM videos.
- Attention-aware reveal prevents jarring modal popups if the user resumed scrolling while waiting on VLM latency.

## Rejected

- **Chrome Side Panel as primary viewer:** Breaks reading flow and causes severe pin collisions.
- **Always-on hover badges on every photo:** Visual clutter and accidental link interference.
- **`chrome.webRequest` / `chrome.debugger` stream sniffing:** MV3 `webRequest` cannot read bodies; `chrome.debugger` displays a permanent browser warning banner.

## Open

- Tune attention-aware scroll threshold (`120 px`) and pill glow after real-world news reading sessions.
