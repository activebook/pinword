# D-004: Scene History Blob Storage & Dual-Stroke Callouts

Status: Accepted · Date: 2026-12-26

## Decision

Upgrade `PinwordDB` to v2 with a `history` store keyed by `imageHash` storing binary JPEG `Blob` images and `<= 260 px` thumbnails alongside per-level analysis `variants` (100-entry LRU with `starred` eviction protection). Render leader lines as dual-stroke SVG polylines (dark halo + off-white core / amber active) and keep the top summary bar single-line with a floating Bilingual Scene Brief popover.

## Why

- Binary `Blob` storage avoids ~33% base64 overhead and keeps popup rendering fast across 100 scenes.
- Deduplicating by `imageHash` lets multiple CEFR/language variants share one thumbnail without duplicating history rows.
- Dual-stroke leader lines maintain high contrast over dark gutters, bright skies, and saturated imagery alike.
- A fixed 1-line bar plus floating popover avoids vertical chrome jumping while exposing full target/native text and audio.

## Rejected

- **Base64 data URLs inside History rows:** Bloats IndexedDB and slows popup list loads.
- **2–3 line wrapping top bar:** Causes variable chrome height and steals vertical space from the diagram stage.
- **Single-stroke pure white leader lines:** Disappears across bright daytime skies and white borders.

## Open

- Whether to add optional scene-history export/import separate from the lightweight Deck JSON export.
