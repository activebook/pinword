---
name: doc-reconcile
description: >-
  Reconciles agent docs (AGENTS.md, DESIGN.md, ARCHITECTURE.md, nested
  AGENTS.md, docs/specs, docs/decisions) with the code. Use when preparing,
  cutting, or tagging a release, or when docs are suspected to be stale.
---

# Doc Reconcile

1. **Scope the changes**
   `prev=$(git describe --tags --abbrev=0 2>/dev/null || git rev-list --max-parents=0 HEAD)`
   `git diff --stat "$prev"..HEAD`
2. **Living docs** (`AGENTS.md`, `DESIGN.md`, `ARCHITECTURE.md`, nested `AGENTS.md` in changed packages):
   - Verify every claim against current code; rewrite in place so only current truth remains.
   - Delete legacy content, stale claims, and anything discoverable from manifests or enforced by CI/linters. Shorten by **deleting**, not by compressing prose; read the diff so the *"why"* survives.
   - Re-check algorithm complexity claims against benchmarks.
   - Apply the test: *"Would an agent get this wrong without this line?"*
3. **Specs** (`docs/specs/`): for each spec shipped in this release, confirm its
   durable knowledge has moved out (decisions → records, cross-cutting rules →
   living docs, behaviour → tests), set `Status: Shipped (<tag>)`, then
   `git mv` it to `docs/specs/archive/`. Leave unfinished specs in place.
4. **Decision log** (`docs/decisions/`): add records for decisions made this
   cycle; mark reversed ones `Superseded by D-MMM`. Never delete records.
5. **Validate**
   - `bash .agents/skills/doc-reconcile/scripts/check.sh .` (line budgets, stamps, relative links)
   - If `DESIGN.md` exists: `npx @google/design.md lint DESIGN.md`
6. **Stamp** each reviewed living doc: `> Last verified: <tag>`.
7. **Hand off** as a PR titled `docs: reconcile for <tag>` for human review.
