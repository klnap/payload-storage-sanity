#!/usr/bin/env bash
set -euo pipefail

fixture_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo 'Set DATABASE_URL to a disposable PostgreSQL database before running this fixture.' >&2
  exit 2
fi
cd "$fixture_dir"
bun run seed
bun run dev > /tmp/payload-storage-sanity-admin-fixture.log 2>&1 &
server_pid=$!
cleanup() {
  kill "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
}
trap cleanup EXIT
ready=false
for attempt in $(seq 1 60); do
  if curl --fail --silent "${FIXTURE_URL:-http://localhost:3100}/admin/login" >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  cat /tmp/payload-storage-sanity-admin-fixture.log >&2
  echo 'Payload admin did not become ready; see the log above.' >&2
  exit 1
fi
bun run e2e
