#!/bin/bash
# Publish the current commit to the public repository (github.com/sirforce/loomwork) as one clean commit:
# the tracked tree of HEAD, without .claude/ and the paths in scripts/public-exclude.txt, on top of the public history. Usage: scripts/publish-public.sh "<message>"
set -euo pipefail
MSG=${1:?commit message}
ROOT=$(git rev-parse --show-toplevel)
WORK=${PUBLIC_WORKTREE:-$ROOT/../loomwork-public}
[ -d "$WORK/.git" ] || git clone -q https://github.com/sirforce/loomwork.git "$WORK"
cd "$WORK" && git pull -q --ff-only && git ls-files -z | xargs -0 rm -f
EXCLUDES=()
while IFS= read -r pat; do [[ -z "$pat" || "$pat" == \#* ]] || EXCLUDES+=(":(exclude,glob)$pat"); done < "$ROOT/scripts/public-exclude.txt"
cd "$ROOT" && git archive HEAD -- . "${EXCLUDES[@]}" | tar -x -C "$WORK" && rm -rf "$WORK/.claude"
cd "$WORK" && git add -A
if git diff --cached --quiet; then echo "nothing to publish"; exit 0; fi
git commit -q -m "$MSG" && git push -q origin main && git log --oneline -1
