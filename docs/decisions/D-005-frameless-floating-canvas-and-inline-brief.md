# D-005: Frameless Floating Canvas, Inline Brief & Seeded Sample

Status: Accepted · Date: 2026-12-26

## Decision

Replace the full-window solid Lightbox modal and right-hand sidebar with a **Frameless Floating Canvas** over a translucent frosted backdrop (`rgba(15, 23, 42, 0.46)` + `5 px` blur): a slim floating top bar with a flat inline expandable translation strip, unobstructed center photo with floating left/right callout rails, and a compact horizontal Bottom Word Dock. Remove `Cached`, `Setting:`, and source-title metadata chrome, and seed the sample café scene once into `History` instead of keeping a permanent header button.

## Why

- The previous `1280×760` modal wasted empty space around smaller images and blocked the article behind it.
- The floating scene popover overlapped the photo and active word; an inline strip directly beneath the top bar never obstructs content.
- Eliminating internal metadata (`Cached`, `Setting:`) and one-time onboarding buttons keeps the extension lean and focused strictly on vocabulary acquisition.

## Rejected

- **Full-window solid dark modal:** Too heavy and visually detached from the reading context.
- **No-dim spotlight with floating tooltip next to active word:** Tooltip overlaps photo edges and light chips lose contrast on busy/dark pages.
- **Permanent `"Try Sample Scene"` header button:** Wastes prime popup chrome after first run.

## Open

- Monitor legibility of frosted glass pills across extremely bright white pages and adjust veil opacity if needed.
