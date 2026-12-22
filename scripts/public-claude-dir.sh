#!/usr/bin/env bash
# Remove everything in <tree>/.claude except rules/ (the feature notes for coding agents, which are public).
# Used by scripts/publish-public.sh. Settings and anything added to .claude/ later stay private by default.
set -euo pipefail

DIR="${1:?tree}/.claude"
if [ -d "$DIR" ]; then
  find "$DIR" -mindepth 1 -maxdepth 1 ! -name rules -exec rm -rf {} +
fi
