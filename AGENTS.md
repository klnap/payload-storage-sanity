# Engineering guidance

This file defines package-specific technical requirements for coding agents working on `@klnap/payload-storage-sanity`.

Maximum quality. Minimum necessary complexity.

Inspect the actual implementation, public declarations, tests, and package configuration before making changes.

## Product boundaries

- Payload owns media documents, authorization, editorial metadata, relationships, drafts, and versions.
- Sanity owns native asset identity, binary storage, and CDN delivery.
- External upload transports move bytes; they do not own media persistence or business rules.
- Admin components extend Payload's native workflows.
- Frontend consumers integrate normalized media assets with native platform APIs.
- Keep one package with explicit runtime entrypoints.

Do not introduce redundant media documents, storage providers, mandatory queues, processing services, or compatibility layers without a concrete product requirement.

## Module boundaries

Maintain the existing dependency architecture:

- `src/core`: configuration and shared core contracts.
- `src/assets`: canonical asset rules, metadata, projection, and presentation.
- `src/payload`: collection integration, access, hooks, storage orchestration, transactions, endpoints, and lifecycle.
- `src/sanity`: provider client, asset metadata, folders, and CDN integration.
- `src/transports`: upload protocol and external transport runtimes.
- `src/admin`: Payload Admin integration.
- `src/consumers`: framework-neutral and Next.js consumer interfaces.
- `src/cli`: transport setup and deployment tooling.
- `src/native`: native server image and video execution, reachable from the dedicated server entrypoint.

Verify the actual dependency-boundary configuration before moving modules or adding imports.

Do not import Payload runtime packages into provider-independent asset rules or Worker runtimes.

The Worker entrypoint must remain independent of Payload, React, Next.js, Sharp, and Node-only server dependencies.

Framework-neutral consumers must not require Payload or frontend framework runtimes.

Keep optional video dependencies isolated from storage-only and image-only consumers.

## Configuration

- Preserve documented defaults and option precedence.
- Keep internal uploads as the zero-configuration transport.
- Do not silently override an existing storage adapter.
- Treat omitted collections differently from explicit collection selection.
- Respect explicit false values.
- Validate conditional credentials and incompatible configuration combinations.
- Avoid redundant public options that expose internal implementation details.

The package is pre-1.0.0. Prefer a coherent current API over obsolete compatibility aliases or legacy configuration branches.

## Asset identity

- Use the complete Sanity project, dataset, and asset identity where lifecycle correctness requires it.
- Treat filename, URL, folder, and MIME metadata as insufficient proof of ownership.
- Sanity may deduplicate identical contents.
- Never assume a successful upload creates an exclusively owned remote asset.
- Keep Payload's native upload fields authoritative for known MIME type and dimensions.
- Do not fabricate unavailable technical metadata.
- Keep media category, MIME type, playback capability, and technical asset role distinct.

`Asset` is the canonical normalized frontend representation.

Do not introduce competing normalized media contracts.

## Upload lifecycle

- Share authorization and persistence rules across supported upload paths.
- Preserve the native Payload upload and document lifecycle.
- External transport tickets and receipts must remain operation-bound.
- Validate the target, authorized operation, identity, expiry, byte count, and returned asset.
- Use durable claims and transaction-safe replay protection.
- Preserve idempotent finalization.
- Recheck authorization and source identity at finalization.
- Do not trust caller-supplied request context as proof of an internal privileged operation.
- Never silently retry an uncertain transfer through another transport.
- Never delete an uncertain or potentially shared remote asset as generic rollback cleanup.

Keep private credentials server-side.

External transports must not permit arbitrary upstream targets.

## PostgreSQL and asset cleanup

Remote deletion must remain post-commit.

Record cleanup work in the same Payload transaction as the relevant mutation.

Preserve durable outbox records and transaction/advisory coordination.

Check supported current, draft, historical, content, and provider references before deleting assets.

Reference checks must fail closed when safety cannot be established.

Preserve revision-conditioned Sanity deletion.

Do not infer a resolved remote mutation from elapsed time, ordinary reads, process restarts, expired locks, or transaction-ID conflicts.

Unknown deletion outcomes must continue blocking the exact affected asset identity.

Do not add automatic force-unlock behavior.

Do not weaken ownership requirements to accommodate unrelated or uncoordinated writers.

Keep cleanup reconciliation separate from Sanity-to-Payload synchronization.

Preserve the distinction between deleting a Payload media record and deleting an underlying Sanity asset.

The package does not provide a distributed transaction across PostgreSQL and Sanity.

## Drafts, versions, posters, and references

- Preserve native Payload drafts, versions, and restoration.
- Retain assets referenced by restorable history.
- Keep reference inspection access-filtered.
- Keep deletion safety independent of the current user's visible reference list.
- A technical video poster belongs to its owning video document.
- Do not create a separate selectable Payload media record for a technical poster.
- Preserve source binding for poster preparation and finalization.
- Video and poster share one normalized focal point.
- Focal-only edits must not re-upload media.
- Poster-only changes must not unnecessarily re-encode video.
- Physical crop changes stored bytes.
- Do not treat physical crop as secure redaction.

## Media preparation

Keep original uploads, automatic optimization, native playback, poster extraction, metadata edits, and physical transformations separate. Optional preparation may keep the original within the effective upload limit. Do not retry with the original after cancellation or silently bypass a requested crop or audio removal.

Check both the source track inventory and Mediabunny's conversion result before transforming video. Mediabunny track IDs are enumeration indexes, so use source identities for container relationships. Protect meaningful tracks and notify the editor when an explicit crop omits verified linked timecode metadata.

Keep image and video processing bounded.

Preserve resource limits, cancellation, error handling, and unsupported-format behavior.

Use the normal upload and finalization lifecycle for prepared files.

Keep Sharp and native subprocess implementations reachable only from `/server`. Verify unused engines and the portable entrypoint with packed consumers.

Native endpoint admission and result finalization must bind the requester, operation, and source. Encode outside database transactions. Stage results under the existing asset locks and protect active source, output, and poster identities from cleanup. Cancellation revokes the proof even if a separate instance still owns the process.

Native subprocesses may open only an inherited input descriptor. Keep executable paths administrator-controlled, restrict demuxers and protocols, bound the environment and resource budgets, and never send raw diagnostics to editors.

Do not introduce a mandatory Sharp dependency. Browser processing remains the default; choose the native server mode explicitly per media type. Do not silently switch engines. The server video capability check must include the seekable `fd` protocol, required codecs and the scale filter option `reset_sar`; never reject an otherwise compatible executable on its version number alone. FFmpeg 8.0 or newer is recommended and 8.1 is verified in integration tests. Do not distribute native executables in the package. FFmpeg and ffprobe are located only by `src/native/executables.ts`; scripts and tests call it instead of reading the environment or assuming a directory.

Do not confuse browser preparation with server-side validation.

Do not claim universal browser codec support or adaptive streaming.

Keep heavy video processing dynamically isolated from unrelated runtime paths.

### Media editing and submission lifecycle

Opening the media editor is read-only. Apply Changes updates pending form edits and their preview without performing final media transformations.

Save executes the required media preparation through the shared operation planner, execution contract, and browser/server preparation adapters.

Use one shared native Payload toast lifecycle:

- Processing, with a percentage only when reliable progress is available.
- Uploading, when an actual upload is performed.
- Native Payload success after successful persistence.

Do not display processing or upload stages for operations that do not require them.

Do not introduce independent processing notifications, duplicate toasts, custom cancellation actions, inline processing messages, or processing overlays.

Preserve internal cancellation, deadlines, stale-result protection, and resource cleanup.

Browser and server engines must implement the same editorial lifecycle and preparation contract. The save planner and shared video-edit plan own the operation decision; `executePreparation` and the preparation lifecycle own dispatch, cancellation, and progress. Adapters report progress through the preparation context, not through independent toasts. Preserve exact source binding for prepared results and invalidate them when relevant inputs change.

## Frontend consumers

Use native Next.js Image behavior for responsive image rendering.

The package owns asset mapping, Sanity URL construction, focal positioning, placeholders, and integration-specific fallbacks.

Do not duplicate native Next.js Image APIs.

Use native `next-video/player` and `next-video/background-player` for the corresponding video modes.

Do not implement a competing custom player API or simulate background mode by hiding ordinary player controls.

Preserve native player properties, mode-specific types, callbacks, accessibility attributes, themes, slots, and refs where supported.

Keep poster image loading independent of video preload.

Preserve custom poster precedence.

Do not apply physical editor crops again during frontend rendering.

Keep shared image quality and sizing options separate from video encoding settings.

Do not initialize video runtimes for image-only dispatch paths.

## Security

- Treat Sanity CDN URLs as public.
- Preserve Payload access control and explicit authorization for Local API operations.
- Never disclose credentials, private metadata, or inaccessible document identities through errors or diagnostics.
- Validate webhook signatures.
- Fail closed for malformed provider responses and ambiguous asset identities.
- Preserve bounded remote fetch behavior and trusted upstream origins.
- Do not weaken signature verification, replay protection, byte limits, or cleanup coordination.
- Do not claim security guarantees unsupported by the actual threat model.

Review security-sensitive changes against both normal and failure paths.

Never run destructive tests against existing consumer assets or a production dataset. Use isolated databases and disposable datasets or deterministic provider fixtures. Database copies do not isolate remote asset ownership. Preserve the sandbox's production-dataset rejection and distinct-dataset requirement for dual-mode development. Do not broaden CORS or CSRF configuration to conceal an incorrect request origin.

Keep release security checks fail-closed. A release exception is specific to its approved dependency graph, manifest, Changeset inventory, advisory inventory, release version, and expiration. Never renew, broaden, or bypass it without explicit maintainer authorization. Keep evidence and distinguish upstream findings from intrinsic product defects.

## Verification

Use the existing verification scripts.

Bun manages workspace installs and ordinary development. Package checks that invoke npm use the npm executable on `PATH`. For reproducible local release qualification, use Node 24.22.3 and provision the same checksum-pinned npm CLI as CI in a temporary directory outside the workspace.

```bash
pss_npm_dir=$(mktemp -d)
RUNNER_TEMP="$pss_npm_dir" GITHUB_PATH="$pss_npm_dir/path" GITHUB_ENV="$pss_npm_dir/env" \
  bash scripts/setup-release-npm.sh
export PATH="$(cat "$pss_npm_dir/path"):$PATH"
```

The independent npm audit runs in CI before release packaging. It inventories the actual npm bundle and is separate from the workspace audit.

Relevant commands include:

```bash
bun run format
bun run lint
bun run typecheck
bun run knip
bun run check:boundaries
bun run test
bun run test:int
bun run build
bun run test:cloudflare-worker
bun run verify:package
bun run check:pack
bun run check:release-matrix
```

Select checks according to the changed contracts.

Use real PostgreSQL integration tests when changing transaction coordination, replay protection, version restoration, reference protection, or asset cleanup.

Use Worker runtime tests when changing the external transfer protocol; build the package before running the Worker fixture.

For changes to server media preparation, exercise actual endpoint and adapter composition with PostgreSQL, Sharp, and FFmpeg where relevant. Enable the native video integration profile with `PSS_TEST_NATIVE_VIDEO=1`; FFmpeg is found the way the plugin finds it, and `PAYLOAD_SANITY_FFMPEG_DIR` is only an override. Report skipped tests separately. Browser codec and visual acceptance remain manual, not evidence from Bun mocks.

Verify actual packed consumer behavior when changing public entrypoints, declarations, optional dependencies, CLI packaging, or runtime boundaries.

Do not substitute mocked success for required transaction or runtime evidence.

Distinguish local workerd tests from hosted Cloudflare verification.

Distinguish simulated provider behavior from live Sanity behavior.

UI testing is intentionally excluded from package verification. Do not add, run, extend, or repair browser/E2E, visual, snapshot, component-rendering, or component-interaction tests.

Preserve pure business-logic, security, integration, and package tests.

Historical performance measurements and explicitly requested benchmark work are separate from routine UI verification.

Do not run heavy or repetitive verification without a relevant reason. If available resources prevent reliable execution, preserve completed evidence and report the blocked checks.

## Documentation

Keep README.md as the single source of truth for the current public product.

Keep PERFORMANCE.md limited to actual measurements, reproducible methodology, and evidence-supported conclusions.

Update documentation when public behavior changes.

Verify examples against actual declarations and implementation.

Do not invent features, configuration options, supported environments, benchmarks, or guarantees.

Do not maintain separate architecture trackers, glossaries, legacy API documentation, or pre-1.0 migration guides and scripts.

Use native platform documentation for upstream APIs rather than reproducing them.

Preserve release history without presenting historical implementation details as current contracts. Use immutable release references for historical documents that no longer exist on main. Describe required application schema changes in the README and Changesets; do not restore obsolete migration guides.
