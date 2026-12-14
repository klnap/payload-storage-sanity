#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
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
status=0
npm audit --json --audit-level=low --registry=https://registry.npmjs.org/ > report.json 2> audit.err || status=$?
if test -s audit.err; then cat audit.err >&2; exit 1; fi
node --input-type=module - "$root" "$status" <<'NODE'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const { assess } = await import(pathToFileURL(process.argv[2] + '/scripts/release-risk.mjs'))
assess('npm', JSON.parse(readFileSync('report.json', 'utf8')), Number(process.argv[3]))
NODE
