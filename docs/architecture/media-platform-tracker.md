# Media platform implementation tracker

Statuses: `pending`, `in progress`, `verified`, `limited`, `blocked`,
`deferred`.
Evidence must identify an executed command, assertion, artifact, or external
record. The architecture specification is
[media-platform.md](./media-platform.md).

| Workstream | Dependencies | Status | Acceptance criteria | Verification evidence | Open risks / blocking decisions |
| --- | --- | --- | --- | --- | --- |
| Baseline and release path | None | verified | Record commit, clean tree, baseline checks, registry/release controls and package size. | `36535cda`; clean `main`; `bun run check` exit 0; npm `0.3.4`/`latest`; baseline tarball 144,430 bytes (197,806 unpacked, 16 files); no pending Changesets/open PRs at baseline; `verify` and CodeQL thresholds are required by the main ruleset; Release workflow creates a Changesets version PR and publishes only in its publish mode. | Gallery geometry is browser-tested in an isolated worktree; broader visual and interaction checks remain deferred. No release PR merge or npm publication is authorized. |
| `feat/media-classification-folders` | Baseline | verified | One classifier; four categories; full folder precedence/disabling matrix; race-safe, project-scoped folder assignment. | PR [#22](https://github.com/klnap/payload-storage-sanity/pull/22) merged as `bdebe74`; full `bun run check` passed; independent review found no material issue. Poster-folder override is covered by the dependent poster lifecycle. | Verify Sanity folder schema/revisions and metadata preservation in later integration checks. |
| `refactor/upload-lifecycle` | Classification/folders | verified | Extract one transport-independent finalization path; keep internal uploads as default; preserve Payload hooks, metadata, folder assignment, dedupe, and failure behavior. | PR [#25](https://github.com/klnap/payload-storage-sanity/pull/25) merged as `90dd1d2`; `bun run check` passed: 604 unit tests, 108 integration tests, build, packed API/type/dependency checks; focused adapter tests passed (19/19); independent review found no material issues after replacing the Cloud Storage `File` type with `UploadFileMeta`; required PR checks passed. | Verify transaction/session claims, retries, drafts, versions, REST, Local API, and failure semantics in the transport workstreams. |
| `feat/upload-transports` | Upload lifecycle | verified | Internal transport remains default; define the versioned HTTP ticket/claim/upload/receipt protocol; support independently authored transports with operation-bound claims and core-owned finalization. | PR #26 merged as `66e6595`; its `verify`, `security`, `analyze`, and CodeQL checks passed; `upload-transport-ledger.int.test.ts` covers durable claim uniqueness. | Real Payload, database, and transport combinations beyond the verified PostgreSQL path remain unverified. |
| `feat/cloudflare-upload-transport` | Upload transports | limited | Stream bounded bytes to the fixed Sanity target; verify signed tickets and return signed receipts; provide a non-destructive CLI scaffold and packed Worker build. | PR #27 merged as `3f446f00c85c37372a2ab64f2f1154d142be395a`; `bun run check` passed: 662 unit tests (32 skipped), 111 PostgreSQL integration tests, Wrangler 4.168.0 workerd test, build, package exports/types, and consumer checks; packed CLI initializes through its npm symlink; Wrangler dry-run built the installed Worker bundle; independent Worker security review found no material issue. Workerd test exercised preflight, claim ordering, a two-chunk stream, and signed receipt with injected claim/Sanity responses. | Real Cloudflare/Sanity account behavior and an end-to-end Payload-to-Worker flow against live services remain unverified. Local development uses a loopback-only HTTP override. |
| `feat/video-media-model` | Classification/folders; upload lifecycle | limited | Add video media type and metadata without inferring playback support from MIME alone. | `bun run check` passed; classifier tests keep audio/video playback support unknown; parser, mapper, and upload-lifecycle tests cover optional Sanity file metadata and Payload `mediaMetadata` mapping. | Live Sanity metadata availability and actual hosted Payload persistence remain unverified; absent metadata stays unavailable. |
| `feat/video-poster-lifecycle` | Video media model; upload lifecycle | limited | Persist poster ownership within the video document; bind v2 tickets and receipts to the video and source asset; validate image bytes and timestamp; use shared focal coordinates; delete only proven-exclusive obsolete assets. | `bun run test`: 694 passed, 0 failed; `bun run test:int`: 112 passed, 0 failed; `bun run test:cloudflare-worker`: passed; `bun run build` and `bun run verify:package` passed. Focused review findings were fixed and rechecked. | Live Sanity and hosted Payload flows remain unverified. Replaced posters stay retained; frame-selection UI is deferred. |
| `feat/media-editorial-lifecycle` | Poster lifecycle | limited | Preserve draft/version behavior, references, and crop semantics through media replacement and poster updates. | PostgreSQL integration tests preserve poster and focal metadata across drafts and versions; focused hook tests cover poster-source locking and rejection of stale video targets. | Hosted Payload version snapshots and live retry behavior remain unverified. |
| `feat/video-consumers` | Video media model; editorial lifecycle | verified | Expose canonical `MediaAsset` and framework-safe image/video consumers through the public API. | Consumer tests passed in `bun run test`; packed public API, types, tree-shaking, and consumer checks passed in `bun run verify:package`. | Browser playback and supported Next.js version behavior remain unverified. |
| Security review and integration verification | Upload transports; Worker; poster lifecycle; editorial lifecycle; consumers | in progress | Independently review authorization, tickets, replay, SSRF, paths, tenant isolation, cleanup, and secrets; run backend integration tests. | Poster-focused independent review found and rechecked fixes for stale-source writes, actual-size authorization, bounded request parsing, and pre-auth body reads. PostgreSQL and Worker runtime suites passed. Baseline: five historical CodeQL alerts are fixed; no open alerts. Main ruleset requires CodeQL with `high_or_higher` security-alert and `errors` code-scanning thresholds. | Live Sanity/Cloudflare validation and full platform security review remain. Dependency-update automation remains unconfirmed. |
| `feat/enhanced-media-management-ui` | Backend workstreams verified | deferred | Build gallery, stable sidebar behavior, media detail views, type indicators, video previews/player, poster timeline/frame selection, and focal-point editing without regressing existing admin behavior. | The isolated gallery fixture reported no overlap or viewport overflow under sidebar toggles and resizing; no layout-source fix was justified. Existing gallery worktree changes remain uncommitted and are preserved. | Defer all visual/UI optimization until phases 1–9 are complete. |
| Final browser verification, documentation, and release readiness | Enhanced UI; all backend workstreams | pending | Verify browser workflows and packed consumers; update docs only for shipped behavior; preserve `0.x` release controls. | No final browser or packed-consumer evidence exists for this initiative. | No release PR merge or npm publication is authorized. |

## Dependency graph

```mermaid
flowchart TD
  baseline[Baseline] --> classification[Media classification and folders]
  classification --> lifecycle[Upload lifecycle]
  lifecycle --> transports[Internal, Cloudflare, and custom transports]
  transports --> worker[Cloudflare Worker and CLI]
  classification --> video[Video model and metadata]
  lifecycle --> video
  video --> posters[Poster ownership and focal point]
  lifecycle --> posters
  posters --> editorial[Drafts, versions, references, and lifecycle]
  video --> consumers[Frontend consumers and public API]
  editorial --> consumers
  transports --> security[Backend security and integration verification]
  worker --> security
  posters --> security
  editorial --> security
  consumers --> security
  security --> admin[Enhanced Media Management UI]
  admin --> final[Final browser verification, docs, and release readiness]
```

## Branch plan

Merge each focused feature branch before starting branches that depend on it.
Start branches from the updated `origin/main`; preserve the existing isolated
gallery worktree and resume it only in the enhanced-UI phase. Do not publish or
merge a release PR as part of implementation.

1. `feat/media-classification-folders` merged as PR #22.
2. PR #25 contains `refactor/upload-lifecycle`; merge after required checks pass.
3. Implement and PR `feat/upload-transports`, then `feat/cloudflare-worker-cli`.
4. Implement and PR `feat/video-media-model`, then
   `feat/video-poster-lifecycle` and `feat/media-editorial-lifecycle`.
5. Implement and PR `feat/video-consumers`.
6. Complete independent backend security and integration verification.
7. Resume `fix/admin-gallery-layout` and deliver
   `feat/enhanced-media-management-ui`.
8. Run final browser, documentation, packed-consumer, and release-readiness
   checks without publishing.
