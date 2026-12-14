#!/usr/bin/env bash
set -euo pipefail

version=12.2.3
sha512=a2f98d4517bbe89bdca7513a88e78f43a1fd66be1730eaea81f69e18d86d46f3f75d29762e8fdaf42d4de7f8d194b2ebb2a09e9bfa268067591e96796baca7d5
directory=$(mktemp -d "${RUNNER_TEMP:?}/release-npm.XXXXXXXX")
cd "$directory"
curl --fail --silent --show-error --retry 3 --connect-timeout 10 --max-time 60 "https://registry.npmjs.org/npm/-/npm-$version.tgz" --output npm.tgz
printf '%s  npm.tgz\n' "$sha512" | sha512sum --check
tar --no-same-owner -xzf npm.tgz
mkdir bin
ln -s ../package/bin/npm-cli.js bin/npm
test "$(bin/npm --version)" = "$version"
printf '%s/bin\n' "$directory" >> "${GITHUB_PATH:?}"
printf 'PSS_RELEASE_NPM_ARCHIVE=%s/npm.tgz\n' "$directory" >> "${GITHUB_ENV:?}"
