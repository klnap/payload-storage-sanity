# Media platform implementation tracker

Statuses: `pending`, `in progress`, `verified`, `limited`, `blocked`,
`deferred`.
Evidence must identify an executed command, assertion, artifact, or external
record. The architecture specification is
[media-platform.md](./media-platform.md).

| Workstream | Dependencies | Status | Acceptance criteria | Verification evidence | Open risks / blocking decisions |
| --- | --- | --- | --- | --- | --- |
| Baseline and release path | None | verified | Record current main, registry/release controls, and package state. | Main `dd0d320` (PR #44 merged); package metadata `0.3.4`; release PR #45 proposes `0.4.0`. Its pack and publish jobs remain behind explicit merge. Main ruleset requires `verify`, linear history, and CodeQL thresholds (`high_or_higher` security alerts; `errors` code-scanning); it does not require a browser job. | No release PR merge, publication, or production deployment is authorized. |
| `feat/media-classification-folders` | Baseline | verified | One classifier; four categories; full folder precedence/disabling matrix; race-safe, project-scoped folder assignment. | PR [#22](https://github.com/klnap/payload-storage-sanity/pull/22) merged as `bdebe74`; full `bun run check` passed; independent review found no material issue. Poster-folder override is covered by the dependent poster lifecycle. | Verify Sanity folder schema/revisions and metadata preservation in later integration checks. |
| `refactor/upload-lifecycle` | Classification/folders | verified | Extract one transport-independent finalization path; keep internal uploads as default; preserve Payload hooks, metadata, folder assignment, dedupe, and failure behavior. | PR [#25](https://github.com/klnap/payload-storage-sanity/pull/25) merged as `90dd1d2`; `bun run check` passed: 604 unit tests, 108 integration tests, build, packed API/type/dependency checks; focused adapter tests passed (19/19); independent review found no material issues after replacing the Cloud Storage `File` type with `UploadFileMeta`; required PR checks passed. | Verify transaction/session claims, retries, drafts, versions, REST, Local API, and failure semantics in the transport workstreams. |
| `feat/upload-transports` | Upload lifecycle | verified | Internal transport remains default; define the versioned HTTP ticket/claim/upload/receipt protocol; support independently authored transports with operation-bound claims and core-owned finalization. | PR #26 merged as `66e6595`; its `verify`, `security`, `analyze`, and CodeQL checks passed; `upload-transport-ledger.int.test.ts` covers durable claim uniqueness. | Real Payload, database, and transport combinations beyond the verified PostgreSQL path remain unverified. |
| `feat/cloudflare-upload-transport` | Upload transports | limited | Stream bounded bytes to the fixed Sanity target; verify signed tickets and return signed receipts; provide a non-destructive CLI scaffold and packed Worker build. | PR #27 merged as `3f446f00c85c37372a2ab64f2f1154d142be395a`; `bun run check` passed: 662 unit tests (32 skipped), 111 PostgreSQL integration tests, Wrangler 4.168.0 workerd test, build, package exports/types, and consumer checks; packed CLI initializes through its npm symlink; Wrangler dry-run built the installed Worker bundle; independent Worker security review found no material issue. Workerd test exercised preflight, claim ordering, a two-chunk stream, and signed receipt with injected claim/Sanity responses. | Real Cloudflare/Sanity account behavior and an end-to-end Payload-to-Worker flow against live services remain unverified. Local development uses a loopback-only HTTP override. |
| `feat/video-media-model` | Classification/folders; upload lifecycle | limited | Add video media type and metadata without inferring playback support from MIME alone. | `bun run check` passed; classifier tests keep audio/video playback support unknown; parser, mapper, and upload-lifecycle tests cover optional Sanity file metadata and Payload `mediaMetadata` mapping. | Live Sanity metadata availability and actual hosted Payload persistence remain unverified; absent metadata stays unavailable. |
| `feat/video-poster-lifecycle` | Video media model; upload lifecycle | limited | Persist poster ownership within the video document; bind v2 tickets and receipts to the video and source asset; validate image bytes and timestamp; use shared focal coordinates; delete only proven-exclusive obsolete assets. | `bun run test:int` passed with PostgreSQL and mocked Sanity; Worker runtime, build, packed API, and package verification passed on the lifecycle branch. PR #32 restore tests cover active poster and source restoration. | Live Sanity and hosted Payload flows remain unverified. Replaced posters stay retained because exclusive ownership and cross-system race safety cannot be proven. |
| `feat/media-editorial-lifecycle` | Poster lifecycle | verified | Preserve draft/version behavior, references, and crop semantics through media replacement and poster updates. | PR [#32](https://github.com/klnap/payload-storage-sanity/pull/32) merged as `2ccc956`; required `verify`, `security`, `analyze`, and CodeQL checks passed. CI PostgreSQL tests cover restoring Sanity asset/poster/focal metadata, rollback after failed restore, and historical reference protection. | Live hosted Payload and Sanity behavior remain unverified. Obsolete posters remain retained because safe cross-system deletion cannot be proven. |
| `feat/video-consumers` | Video media model; editorial lifecycle | verified | Expose canonical `MediaAsset` and framework-safe image/video consumers through the public API. | PR [#31](https://github.com/klnap/payload-storage-sanity/pull/31) merged as `10b595f`; required checks passed on updated head `6a3c0fa`, which includes PR #32. Focused consumer tests and packed public API checks passed. | Live consuming-site behavior is not independently exercised; unit and packed API checks cover public contracts. |
| Security review and integration verification | Upload transports; Worker; poster lifecycle; editorial lifecycle; consumers | limited | Independently review authorization, tickets, replay, SSRF, paths, tenant isolation, cleanup, and secrets; run backend integration tests. | PR #43 (`554beaa`) fixes and regression-tests non-atomic external poster finalization, a video-restore/poster-write race, cross-tenant webhook scope omission, malformed asset deletion ambiguity, and file-asset sync classification. PR #44 reconciles the tracker. Independent reviewers found no further actionable issue. The non-UI unit gate passed 734 tests; the disposable PostgreSQL integration suite passed 112/112. PR CI `verify`, `security`, `analyze`, and CodeQL all pass on the final head. Package build, public API/declarations, dependency boundaries, Knip, packed artifact, and release matrix checks passed in CI. `bun audit --audit-level=high` passes; two moderate advisories remain confined to the pinned npm development tool and its bundled glob/minimatch. | No live Cloudflare/Sanity verification or production credentials were used. Replaced posters remain retained because exclusive ownership and cross-system race safety cannot be proven. Two moderate development-tool advisories remain; no affected package runtime dependency is shipped. UI verification is intentionally excluded by project policy. |
| Final engineering follow-up | Integrated package | verified | Correct generated Cloudflare collision checks, prevent unsafe delete-webhook races with external uploads, avoid unnecessary hashing, and reconcile package documentation/types. | Branch `audit/final-engineering`; focused tests passed (109 tests across plugin, adapter, scaffold, and Worker protocol); `bun run check` passed including 115 PostgreSQL integration tests, Worker runtime, build, package exports/declarations, and packed checks; release matrix passed all five clean consumer fixtures; `bun audit --audit-level=high`, Gitleaks, zizmor, and actionlint found no actionable findings. Removed a dead internal type export identified by Knip. | Verification used Bun 1.4.4 locally (repository pins 1.4.5; hosted CI remains authoritative). No disposable live Sanity/Cloudflare credentials were available. Release PR #45 remains unmerged. |
| `feat/enhanced-media-management-ui` | Backend review and actionable fixes | verified | Implement gallery layouts, media detail views, type indicators, video previews/player, poster timeline/frame selection, and focal-point editing while preserving Payload-native interactions. | PRs [#34](https://github.com/klnap/payload-storage-sanity/pull/34)–[#40](https://github.com/klnap/payload-storage-sanity/pull/40) are merged. Source includes justified/grid/list layouts, persistent type indicators, video previews, bounded image/video detail, native audio, shared focal editing, and explicit poster confirmation/persistence/retry. Current source review found no concrete missing UI feature. | UI testing is intentionally excluded by project policy. The prior browser fixture is removed; visual behavior and UI interactions are not release gates. Live Sanity and external v2 poster transport remain unverified. |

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
  admin --> final[Docs and release readiness; UI testing excluded by policy]
```

## Integration status

PR #22, PRs #25–#44 are merged. This branch contains follow-up CLI,
transport lifecycle, and documentation corrections with local package and clean-consumer verification complete; hosted branch checks remain authoritative. The last recorded package release gate
passed with repository-pinned Bun 1.4.5. UI testing is intentionally excluded
by project policy and is not a completion or release-readiness gate. The package
test command skips `.test.tsx` component suites; the dedicated UI browser CI job
and its fixture are also removed. Release PR #45 remains open and unpublished;
no release was merged or published as part of this audit.
