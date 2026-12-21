#!/usr/bin/env bash
# Builds the Solo-only static site and pushes it to the sovnation-jeu repo,
# which GitHub Pages serves at https://jeu.munint.fr.
# Usage: scripts/sovnation/publish-site.sh [checkout-dir]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SITE="${1:-/tmp/sovnation-jeu}"
cd "$ROOT"
# The page links to the source of the version it runs (AGPL v3): that commit
# has to be on GitHub, and be what is built.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Commit your changes first: the site links to the commit it runs." >&2
  exit 1
fi
git fetch -q origin
if [ -z "$(git branch -r --contains HEAD)" ]; then
  echo "Push this commit first: the site links to its source on GitHub." >&2
  exit 1
fi
npm run build-solo
if [ ! -d "$SITE/.git" ]; then
  git clone --depth 1 https://github.com/tymorbougarras/sovnation-jeu "$SITE"
fi
COMMIT="$(git rev-parse --short HEAD)"
# Replace the built files, keep the repo's own files.
find "$SITE" -mindepth 1 -maxdepth 1 \
  ! -name .git ! -name README.md ! -name 'LICENSE*' ! -name 'LICENSING.md' \
  -exec rm -rf {} +
cp -a dist-solo/. "$SITE/"
rm -f "$SITE/.htaccess"
cp "$SITE/index.html" "$SITE/404.html"
touch "$SITE/.nojekyll"
echo jeu.munint.fr > "$SITE/CNAME"
cd "$SITE"
git add -A
git -c user.name=Tymor \
  -c user.email=77198608+tymorbougarras@users.noreply.github.com \
  commit -q -m "SovNation Solo build ($COMMIT)" || echo "nothing to publish"
git -c push.negotiate=true push -q origin main
