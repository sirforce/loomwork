#!/usr/bin/env bash
# Publish the Loomwork npm packages, in dependency order.
#
#   scripts/publish-npm.sh --dry-run    build, check and show what would be published; publishes nothing
#   scripts/publish-npm.sh              the same, then publish (asks before it starts)
#
# You need to be logged in (npm whoami) and a member of the loomwork-cms organisation on npm. With two-factor
# authentication on, pnpm asks for a one-time code for each package.
#
# Publishing is permanent: a version number can never be used again, and a package can only be unpublished
# within 72 hours. Bump the versions in packages/*/package.json before publishing a second time.
#
# pnpm is used, not npm, because it rewrites the workspace:^ links between the packages to real versions.
set -euo pipefail
cd "$(dirname "$0")/.."

DRY=""
[ "${1:-}" = "--dry-run" ] && DRY="--dry-run"
# Dependencies first: mcp needs client and forms on the registry; create-loomwork-site names them all
PACKAGES=(client forms mcp cli create-loomwork-site)

if [ -n "$(git status --porcelain -- packages starters)" ]; then
  echo "packages/ or starters/ has uncommitted changes. Commit first: what is published should be what is in git." >&2
  exit 1
fi

echo "== Building"
pnpm install --frozen-lockfile >/dev/null
for p in "${PACKAGES[@]}"; do pnpm --filter "./packages/$p" build >/dev/null; done

echo "== Tests"
for p in "${PACKAGES[@]}"; do pnpm --filter "./packages/$p" test >/dev/null; echo "  $p: tests pass"; done

echo "== Starters installed on their own (advisories, and that npm can install them)"
node scripts/audit-starters.mjs

echo "== What would be published"
for p in "${PACKAGES[@]}"; do
  name=$(node -p "require('./packages/$p/package.json').name")
  version=$(node -p "require('./packages/$p/package.json').version")
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "https://registry.npmjs.org/${name/\//%2F}/$version")" = "200" ]; then
    echo "  $name@$version is already on npm. Bump its version first." >&2
    exit 1
  fi
  echo "  $name@$version"
done

if [ -z "$DRY" ]; then
  echo
  echo "Logged in to npm as: $(npm whoami)"
  read -r -p "Publish these ${#PACKAGES[@]} packages to the public npm registry? This cannot be undone. Type 'publish' to go on: " answer
  [ "$answer" = "publish" ] || { echo "Nothing was published."; exit 1; }
fi

for p in "${PACKAGES[@]}"; do
  echo "== packages/$p"
  (cd "packages/$p" && pnpm publish --access public --no-git-checks $DRY)
done

if [ -z "$DRY" ]; then
  echo
  echo "Published. Check it from an empty folder:  npx create-loomwork-site@latest my-site"
fi
