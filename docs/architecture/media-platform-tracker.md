# Media platform implementation tracker

Statuses: `pending`, `in progress`, `verified`, `limited`, `blocked`,
`deferred`.
Evidence must identify an executed command, assertion, artifact, or external
record. The architecture specification is
[media-platform.md](./media-platform.md).

| Workstream | Dependencies | Status | Acceptance criteria | Verification evidence | Open risks / blocking decisions |
| --- | --- | --- | --- | --- | --- |
| Baseline and release path | None | verified | Record current main, registry/release controls, and package state. | Main `a84ea038`; npm `0.3.4`/`latest`; release PR #24 remains open. Ruleset requires `verify`, linear history, and CodeQL thresholds (`high_or_higher` security alerts; `errors` code-scanning). | No release PR merge, publication, or production deployment is authorized. |
| `feat/media-classification-folders` | Baseline | verified | One classifier; four categories; full folder precedence/disabling matrix; race-safe, project-scoped folder assignment. | PR [#22](https://github.com/klnap/payload-storage-sanity/pull/22) merged as `bdebe74`; full `bun run check` passed; independent review found no material issue. Poster-folder override is covered by the dependent poster lifecycle. | Verify Sanity folder schema/revisions and metadata preservation in later integration checks. |
| `refactor/upload-lifecycle` | Classification/folders | verified | Extract one transport-independent finalization path; keep internal uploads as default; preserve Payload hooks, metadata, folder assignment, dedupe, and failure behavior. | PR [#25](https://github.com/klnap/payload-storage-sanity/pull/25) merged as `90dd1d2`; `bun run check` passed: 604 unit tests, 108 integration tests, build, packed API/type/dependency checks; focused adapter tests passed (19/19); independent review found no material issues after replacing the Cloud Storage `File` type with `UploadFileMeta`; required PR checks passed. | Verify transaction/session claims, retries, drafts, versions, REST, Local API, and failure semantics in the transport workstreams. |
| `feat/upload-transports` | Upload lifecycle | verified | Internal transport remains default; define the versioned HTTP ticket/claim/upload/receipt protocol; support independently authored transports with operation-bound claims and core-owned finalization. | PR #26 merged as `66e6595`; its `verify`, `security`, `analyze`, and CodeQL checks passed; `upload-transport-ledger.int.test.ts` covers durable claim uniqueness. | Real Payload, database, and transport combinations beyond the verified PostgreSQL path remain unverified. |
| `feat/cloudflare-upload-transport` | Upload transports | limited | Stream bounded bytes to the fixed Sanity target; verify signed tickets and return signed receipts; provide a non-destructive CLI scaffold and packed Worker build. | PR #27 merged as `3f446f00c85c37372a2ab64f2f1154d142be395a`; `bun run check` passed: 662 unit tests (32 skipped), 111 PostgreSQL integration tests, Wrangler 4.168.0 workerd test, build, package exports/types, and consumer checks; packed CLI initializes through its npm symlink; Wrangler dry-run built the installed Worker bundle; independent Worker security review found no material issue. Workerd test exercised preflight, claim ordering, a two-chunk stream, and signed receipt with injected claim/Sanity responses. | Real Cloudflare/Sanity account behavior and an end-to-end Payload-to-Worker flow against live services remain unverified. Local development uses a loopback-only HTTP override. |
| `feat/video-media-model` | Classification/folders; upload lifecycle | limited | Add video media type and metadata without inferring playback support from MIME alone. | `bun run check` passed; classifier tests keep audio/video playback support unknown; parser, mapper, and upload-lifecycle tests cover optional Sanity file metadata and Payload `mediaMetadata` mapping. | Live Sanity metadata availability and actual hosted Payload persistence remain unverified; absent metadata stays unavailable. |
| `feat/video-poster-lifecycle` | Video media model; upload lifecycle | limited | Persist poster ownership within the video document; bind v2 tickets and receipts to the video and source asset; validate image bytes and timestamp; use shared focal coordinates; delete only proven-exclusive obsolete assets. | `bun run test`: 694 passed, 0 failed; `bun run test:int`: 112 passed, 0 failed; `bun run test:cloudflare-worker`: passed; `bun run build` and `bun run verify:package` passed. Focused review findings were fixed and rechecked. | Live Sanity and hosted Payload flows remain unverified. Replaced posters stay retained; frame-selection UI is deferred. |
| `feat/media-editorial-lifecycle` | Poster lifecycle | verified | Preserve draft/version behavior, references, and crop semantics through media replacement and poster updates. | PR [#32](https://github.com/klnap/payload-storage-sanity/pull/32) merged as `2ccc956`; required `verify`, `security`, `analyze`, and CodeQL checks passed. CI PostgreSQL tests cover restoring Sanity asset/poster/focal metadata, rollback after failed restore, and historical reference protection. | Live hosted Payload and Sanity behavior remain unverified. Obsolete posters remain retained because safe cross-system deletion cannot be proven. |
| `feat/video-consumers` | Video media model; editorial lifecycle | in progress | Expose canonical `MediaAsset` and framework-safe image/video consumers through the public API. | PR [#31](https://github.com/klnap/payload-storage-sanity/pull/31) updated to `6a3c0fa` after PR #32 merged; its required checks are running. Original-head checks and focused video consumer tests passed. | Combined packed verification on the updated head remains pending. |
| Security review and integration verification | Upload transports; Worker; poster lifecycle; editorial lifecycle; consumers | in progress | Independently review authorization, tickets, replay, SSRF, paths, tenant isolation, cleanup, and secrets; run backend integration tests. | Independent review found three PR #32 defects; focused regression tests now cover them. PR #32 CI and CodeQL passed, including PostgreSQL integration. Full package unit suite: 703 passed, 32 skipped. | PR #31 updated checks remain pending. Live Cloudflare/Sanity verification was not run; production credentials were not used. |
| `feat/enhanced-media-management-ui` | Backend review and actionable fixes | in progress | Build gallery, stable sidebar behavior, media detail views, type indicators, video previews/player, poster timeline/frame selection, and focal-point editing without regressing existing admin behavior. | Branch `feat/enhanced-media-management-ui` started from `a84ea03`. Historical branch `fix/gallery-row-containers` remains at `7af3637`; its worktree is missing and no painted-frame trace survives. | Real Payload browser traces must verify intermediate frames; geometry-only tests do not establish animation stability. |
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

## Integration status

PRs #22 and #25–#30 plus editorial PR #32 are merged. Consumer PR #31 is the
remaining approved backend feature PR; its branch was updated after #32 and
checks are pending. The enhanced UI branch started from earlier main. Update it
from main after #31 merges, then verify the combined code. Keep release PR #24
open and unpublished.
