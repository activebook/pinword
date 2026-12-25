#!/usr/bin/env bash
# Validates agent docs: line budgets, "Last verified" stamps, and relative links.
# Usage: check.sh [repo-dir]   (exit 1 on any violation)
set -euo pipefail

root=$(cd "${1:-.}" && pwd)
violations=0

report() { printf '✗ %s\n' "$*"; violations=$((violations + 1)); }

budget_for() {
  case "$1" in
    "$root/AGENTS.md") echo 150 ;;
    */AGENTS.md) echo 100 ;;
    "$root/DESIGN.md" | "$root/ARCHITECTURE.md") echo 300 ;;
    "$root"/docs/decisions/*) echo 30 ;;
    "$root"/docs/specs/archive/*) ;;
    "$root"/docs/specs/*) echo 150 ;;
  esac
}

check_links() {
  local file=$1 dir target
  dir=$(dirname "$file")
  grep -oE '\]\([^)]+\)' "$file" | sed -E 's/^\]\(([^)#]*).*/\1/' | while read -r target; do
    case "$target" in '' | http*://* | mailto:*) continue ;; esac
    [[ -e "$dir/$target" ]] || echo "$target"
  done || true
}

docs=$(
  find "$root" -name AGENTS.md -not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/vendor/*'
  for f in DESIGN.md ARCHITECTURE.md; do [[ -f "$root/$f" ]] && echo "$root/$f"; done
  for d in decisions specs; do
    [[ -d "$root/docs/$d" ]] && find "$root/docs/$d" -name '*.md'
  done
) || true

[[ -f "$root/AGENTS.md" ]] || report "AGENTS.md missing at repo root"

for expected in AGENTS.md DESIGN.md ARCHITECTURE.md; do
  if [[ -e "$root/$expected" ]]; then
    actual=$(ls -1 "$root" 2>/dev/null | grep -Fix "$expected" | head -n 1 || true)
    if [[ -n "$actual" && "$actual" != "$expected" ]]; then
      report "$actual: wrong filename case (must be $expected for case-sensitive CI)"
    fi
  fi
done

while read -r file; do
  [[ -n "$file" ]] || continue
  rel=${file#"$root"/}
  lines=$(wc -l <"$file" | tr -d ' ')
  limit=$(budget_for "$file")
  [[ -n "$limit" && "$lines" -gt "$limit" ]] && report "$rel: $lines lines exceeds budget of $limit"
  case "$rel" in
    docs/decisions/* | docs/specs/*) ;;
    *) grep -q '^> Last verified:' "$file" || report "$rel: missing '> Last verified:' stamp" ;;
  esac
  for broken in $(check_links "$file"); do report "$rel: broken link → $broken"; done
done <<<"$docs"

if ((violations)); then
  echo "$violations violation(s)."
  exit 1
fi
echo "✓ Agent docs OK"
