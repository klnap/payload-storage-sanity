#!/usr/bin/env bash
set -euo pipefail

archive=${PSS_RELEASE_NPM_ARCHIVE:?Run setup-release-npm.sh first}
cli="$(dirname "$archive")/bin/npm"
test "$(command -v npm)" = "$cli"
test "$(npm --version)" = 12.2.3
directory=$(mktemp -d "${RUNNER_TEMP:?}/release-npm-audit.XXXXXXXX")
trap 'rm -rf -- "$directory"' EXIT
cd "$directory"
printf '{"private":true}\n' > package.json

# Audit the official bundle in its own lockfile with no lifecycle scripts or registry dependencies.
npm install --offline --ignore-scripts --no-audit --no-fund --save-exact "$archive"
npm audit --audit-level=low --registry=https://registry.npmjs.org/
