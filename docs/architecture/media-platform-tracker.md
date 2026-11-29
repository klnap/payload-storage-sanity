# Media platform implementation tracker

Statuses: `pending`, `in progress`, `verified`, `limited`, `blocked`,
`deferred`.
Evidence must identify an executed command, assertion, artifact, or external
record. The architecture specification is
[media-platform.md](./media-platform.md).

| Workstream | Dependencies | Status | Acceptance criteria | Verification evidence | Open risks / blocking decisions |
| --- | --- | --- | --- | --- | --- |
| Baseline and release path | None | verified | Record current main, registry/release controls, and package state. | Main `10b595fd`; npm `0.3.4`/`latest`; release PR #24 remains open and proposes `0.4.0`. Ruleset requires `verify`, linear history, and CodeQL thresholds (`high_or_higher` security alerts; `errors` code-scanning). | No release PR merge, publication, or production deployment is authorized. |
| `feat/media-classification-folders` | Baseline | verified | One classifier; four categories; full folder precedence/disabling matrix; race-safe, project-scoped folder assignment. | PR [#22](https://github.com/klnap/payload-storage-sanity/pull/22) merged as `bdebe74`; full `bun run check` passed; independent review found no material issue. Poster-folder override is covered by the dependent poster lifecycle. | Verify Sanity folder schema/revisions and metadata preservation in later integration checks. |
| `refactor/upload-lifecycle` | Classification/folders | verified | Extract one transport-independent finalization path; keep internal uploads as default; preserve Payload hooks, metadata, folder assignment, dedupe, and failure behavior. | PR [#25](https://github.com/klnap/payload-storage-sanity/pull/25) merged as `90dd1d2`; `bun run check` passed: 604 unit tests, 108 integration tests, build, packed API/type/dependency checks; focused adapter tests passed (19/19); independent review found no material issues after replacing the Cloud Storage `File` type with `UploadFileMeta`; required PR checks passed. | Verify transaction/session claims, retries, drafts, versions, REST, Local API, and failure semantics in the transport workstreams. |
| `feat/upload-transports` | Upload lifecycle | verified | Internal transport remains default; define the versioned HTTP ticket/claim/upload/receipt protocol; support independently authored transports with operation-bound claims and core-owned finalization. | PR #26 merged as `66e6595`; its `verify`, `security`, `analyze`, and CodeQL checks passed; `upload-transport-ledger.int.test.ts` covers durable claim uniqueness. | Real Payload, database, and transport combinations beyond the verified PostgreSQL path remain unverified. |
| `feat/cloudflare-upload-transport` | Upload transports | limited | Stream bounded bytes to the fixed Sanity target; verify signed tickets and return signed receipts; provide a non-destructive CLI scaffold and packed Worker build. | PR #27 merged as `3f446f00c85c37372a2ab64f2f1154d142be395a`; `bun run check` passed: 662 unit tests (32 skipped), 111 PostgreSQL integration tests, Wrangler 4.168.0 workerd test, build, package exports/types, and consumer checks; packed CLI initializes through its npm symlink; Wrangler dry-run built the installed Worker bundle; independent Worker security review found no material issue. Workerd test exercised preflight, claim ordering, a two-chunk stream, and signed receipt with injected claim/Sanity responses. | Real Cloudflare/Sanity account behavior and an end-to-end Payload-to-Worker flow against live services remain unverified. Local development uses a loopback-only HTTP override. |
| `feat/video-media-model` | Classification/folders; upload lifecycle | limited | Add video media type and metadata without inferring playback support from MIME alone. | `bun run check` passed; classifier tests keep audio/video playback support unknown; parser, mapper, and upload-lifecycle tests cover optional Sanity file metadata and Payload `mediaMetadata` mapping. | Live Sanity metadata availability and actual hosted Payload persistence remain unverified; absent metadata stays unavailable. |
| `feat/video-poster-lifecycle` | Video media model; upload lifecycle | limited | Persist poster ownership within the video document; bind v2 tickets and receipts to the video and source asset; validate image bytes and timestamp; use shared focal coordinates; delete only proven-exclusive obsolete assets. | `bun run test:int` passed with PostgreSQL and mocked Sanity; Worker runtime, build, packed API, and package verification passed on the lifecycle branch. PR #32 restore tests cover active poster and source restoration. | Live Sanity and hosted Payload flows remain unverified. Replaced posters stay retained because exclusive ownership and cross-system race safety cannot be proven. Frame selection is implemented in PR #34 but awaits browser verification. |
| `feat/media-editorial-lifecycle` | Poster lifecycle | verified | Preserve draft/version behavior, references, and crop semantics through media replacement and poster updates. | PR [#32](https://github.com/klnap/payload-storage-sanity/pull/32) merged as `2ccc956`; required `verify`, `security`, `analyze`, and CodeQL checks passed. CI PostgreSQL tests cover restoring Sanity asset/poster/focal metadata, rollback after failed restore, and historical reference protection. | Live hosted Payload and Sanity behavior remain unverified. Obsolete posters remain retained because safe cross-system deletion cannot be proven. |
| `feat/video-consumers` | Video media model; editorial lifecycle | verified | Expose canonical `MediaAsset` and framework-safe image/video consumers through the public API. | PR [#31](https://github.com/klnap/payload-storage-sanity/pull/31) merged as `10b595f`; required checks passed on updated head `6a3c0fa`, which includes PR #32. Focused consumer tests and packed public API checks passed. | Browser playback and custom CDN behavior in a consuming Next app remain unverified. |
| Security review and integration verification | Upload transports; Worker; poster lifecycle; editorial lifecycle; consumers | limited | Independently review authorization, tickets, replay, SSRF, paths, tenant isolation, cleanup, and secrets; run backend integration tests. | Independent backend review findings in PR #32 were fixed with regression tests. PR #32/#31 CI and CodeQL passed; PR #32 PostgreSQL tests used mocked Sanity. PR #34's `bun run check` passed, including package integration tests. The UI branch unit suite passed 729 tests with 32 PostgreSQL-dependent tests skipped locally. | No live Cloudflare or Sanity verification; production credentials were not used. This limits hosted-service assurance, not local implementation. |
| `feat/enhanced-media-management-ui` | Backend review and actionable fixes | in progress | Build gallery, stable sidebar behavior, media detail views, type indicators, video previews/player, poster timeline/frame selection, and focal-point editing without regressing existing admin behavior. | PR [#34](https://github.com/klnap/payload-storage-sanity/pull/34) merged as `6a16fc4` from head `08c04c3`; PR [#35](https://github.com/klnap/payload-storage-sanity/pull/35) merged as `a06816a` fixes the poster drawer modal state and clamps frame seeking to the persisted duration. PR [#36](https://github.com/klnap/payload-storage-sanity/pull/36) merged as `f46dee0` adds packed browser coverage for audio/file badges and details. PR [#37](https://github.com/klnap/payload-storage-sanity/pull/37) merged as `08797bf` verifies video preview playback, pointer-exit cleanup, and reduced-motion suppression. PR [#39](https://github.com/klnap/payload-storage-sanity/pull/39) merged as `ac7ad56` verifies poster-save failure recovery. The implementation adds explicit justified rows, persistent media-type indicators, video hover previews, bounded image/video detail, native audio, shared focal editing, and explicit poster confirmation. The flex-shrink correction keeps tiles within explicit row widths while retaining their aspect ratios. `bun run check:release` passed with repository-pinned Bun 1.4.5: 732 unit tests, 112 PostgreSQL integration tests, Worker runtime, packed API/type checks, and all release fixtures. The packed browser fixture passes six tests against disposable PostgreSQL, including idle-state image/video/audio/file badges, sidebar geometry, image bounds, audio/PDF detail artwork, a native video `playing` event and preview cleanup on pointer exit, reduced-motion suppression, and video seek/cancel/frame confirmation; an injected first save failure preserves the selected poster and the second explicit save succeeds. Seeking and cancellation issue no poster request; the selected timestamp stays within the stored five-second duration. PRs #35–#39 checks passed: verify, browser, security, analyze, and CodeQL. | The mobile full-screen drawer is separate from the desktop sidebar assertion. Selection drawers, restricted users, themes, keyboard navigation, crop/reference/version workflows, and single-active-preview behavior across multiple video tiles remain unverified. The poster test uses mocked Sanity and the internal transport; live Sanity and external v2 poster transport remain unverified. |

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

PR #22 and PRs #25–#34 are merged. PR #34 merged as `6a16fc4`; PR #33 merged the tracker
reconciliation as `cec16f7`. Follow-up PR #35 addresses the poster-selector modal
and duration boundary. The packed browser fixture runs against Payload and
PostgreSQL; its three checks pass locally. The sidebar test captures real Chrome
frames and validates tile geometry across the desktop navigation animation. The
follow-up also passes the package release gate. Keep release PR #24 open and
unpublished.
