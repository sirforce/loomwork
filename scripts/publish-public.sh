#!/usr/bin/env bash
# Publish the current commit to the public repository (github.com/sirforce/loomwork) as one clean commit:
# the paths of HEAD listed in scripts/public-include.txt, without .claude/ (except .claude/rules/) and the paths
# in scripts/public-exclude.txt, on top of the public history. PUBLISH_DRY_RUN=1 shows the change and publishes nothing.
#
#   scripts/publish-public.sh "<message>"
#
# Failures stop the script (one command per line; no `a && b` chains that would defeat set -e).
# Before committing, the extracted tree is scanned for likely secrets (private keys, non-fixture
# cms_read_/cms_write_ keys, common token formats, .env files). The scan lists what it found and
# exits non-zero when anything matches.
set -euo pipefail

MSG=${1:?commit message}
ROOT=$(git rev-parse --show-toplevel)
WORK=${PUBLIC_WORKTREE:-$ROOT/../loomwork-public}

if [ ! -d "$WORK/.git" ]; then
  git clone -q https://github.com/sirforce/loomwork.git "$WORK"
fi

cd "$WORK"
git pull -q --ff-only

# Clear the previous published tree (tracked files only). Empty trees are fine.
if [ -n "$(git ls-files)" ]; then
  git ls-files -z | xargs -0 rm -f
fi

EXCLUDES=()
while IFS= read -r pat; do
  if [[ -z "$pat" || "$pat" == \#* ]]; then
    continue
  fi
  EXCLUDES+=(":(exclude,glob)$pat")
done < "$ROOT/scripts/public-exclude.txt"

# Only what is listed is published: a path nobody decided about stays private (scripts/public-include.txt).
INCLUDES=()
while IFS= read -r path; do
  if [[ -z "$path" || "$path" == \#* ]]; then
    continue
  fi
  INCLUDES+=("$path")
done < "$ROOT/scripts/public-include.txt"
if [ "${#INCLUDES[@]}" -eq 0 ]; then
  echo "scripts/public-include.txt lists nothing: refusing to publish an empty tree" >&2
  exit 1
fi

cd "$ROOT"
git archive HEAD -- "${INCLUDES[@]}" "${EXCLUDES[@]}" | tar -x -C "$WORK"
"$ROOT/scripts/public-claude-dir.sh" "$WORK"

# Refuse to publish when the extracted tree still looks like it contains secrets.
node "$ROOT/scripts/publish-scan.mjs" "$WORK"

cd "$WORK"
git add -A
if git diff --cached --quiet; then
  echo "nothing to publish"
  exit 0
fi

# PUBLISH_DRY_RUN=1: show what would change and put the public checkout back as it was.
if [ "${PUBLISH_DRY_RUN:-}" = "1" ]; then
  echo "Dry run: this is what a publish would change."
  git diff --cached --stat | tail -1
  git diff --cached --name-status --diff-filter=D | cut -f2 | cut -d/ -f1-2 | sort | uniq -c | sed 's/^/  removed: /'
  git diff --cached --name-status --diff-filter=A | cut -f2 | cut -d/ -f1-2 | sort | uniq -c | sed 's/^/  added: /'
  git reset -q --hard HEAD
  git clean -fdq
  exit 0
fi

echo "About to publish the staged tree (review with: git -C \"$WORK\" diff --cached --stat)"
git commit -q -m "$MSG"
git push -q origin main
git log --oneline -1
