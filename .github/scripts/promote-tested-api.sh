#!/usr/bin/env bash
set -euo pipefail

version=$(jq -er '.version | select(test("^[0-9]+\\.[0-9]+\\.[0-9]+$"))' package/.aux4)
archive="aux4_api_${version}.zip"
tag="v${version}"
git merge-base --is-ancestor "$tag" HEAD
git diff --exit-code --quiet "$tag" HEAD -- . ':!.github'
user_agent='aux4/5.2.20 (linux; amd64; package promotion)'
dev="https://dev.api.hub.aux4.io/v1/packages/public/aux4/api/$version"
prod="https://api.hub.aux4.io/v1/packages/public/aux4/api/$version"
digest=$(curl --proto '=https' -fsS -A "$user_agent" "$dev" | jq -er --arg version "$version" '
  select(.scope == "aux4" and .name == "api" and .version == $version and .paid != true)
  | .sha256.default | select(test("^[0-9a-f]{64}$"))')

gh release download "$tag" --pattern "$archive"
echo "$digest  $archive" | sha256sum --check
unzip -p "$archive" aux4/api/.aux4 | jq -e --arg version "$version" '
  .scope == "aux4" and .name == "api" and .version == $version and
  (.repository // "public") == "public" and .private != true' >/dev/null
unzip -p "$archive" aux4/api/lib/server.js | cmp - package/lib/server.js

spec=$(mktemp)
trap 'rm -f "$spec"' EXIT
code=$(curl --proto '=https' -sS -A "$user_agent" -o "$spec" -w '%{http_code}' "$prod")
case "$code" in
  200) jq -e --arg digest "$digest" '.sha256.default == $digest' "$spec" >/dev/null ;;
  404)
    docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/workspace:ro" -w /workspace \
      -e AUX4_ACCESS_TOKEN --entrypoint aux4 aux4/aux4:latest aux4 pkger publish --repository public "$archive"
    ;;
  *) echo "Production registry lookup failed with HTTP $code" >&2; exit 1 ;;
esac
