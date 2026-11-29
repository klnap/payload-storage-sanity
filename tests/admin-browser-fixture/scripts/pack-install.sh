#!/usr/bin/env bash
set -euo pipefail

fixture_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
package_root="$(cd "$fixture_dir/../.." && pwd)"

(
  cd "$package_root"
  bun run build
)
rm -f "$fixture_dir"/payload-storage-sanity-*.tgz "$fixture_dir/payload-storage-sanity.tgz"
npm pack "$package_root" --pack-destination "$fixture_dir"
packed_file="$(find "$fixture_dir" -maxdepth 1 -name 'klnap-payload-storage-sanity-*.tgz' -print -quit)"
if [[ -z "$packed_file" ]]; then
  packed_file="$(find "$fixture_dir" -maxdepth 1 -name 'payload-storage-sanity-*.tgz' -print -quit)"
fi
if [[ -z "$packed_file" ]]; then
  echo 'npm pack did not produce the package tarball' >&2
  exit 1
fi
mv "$packed_file" "$fixture_dir/payload-storage-sanity.tgz"
cd "$fixture_dir"
bun install --force
DATABASE_URL="${DATABASE_URL:-postgres://fixture:fixture@127.0.0.1:5432/fixture}" bun run importmap
