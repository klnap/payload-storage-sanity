# Media platform implementation tracker

Statuses: `pending`, `in progress`, `verified`, `limited`, `blocked`,
`deferred`. Evidence records commands, assertions, artifacts, or external
records. The architecture specification is
[media-platform.md](./media-platform.md).

| Workstream | Dependencies | Status | Acceptance criteria | Verification evidence | Open risks / blocking decisions |
| --- | --- | --- | --- | --- | --- |
| Baseline and release path | None | verified | Record current main, registry/release controls, and package state. | Main `a84ea038`; npm `0.3.4`/`latest`; release PR #24 remains open. Ruleset requires `verify`, linear history, and CodeQL thresholds (`high_or_higher` security alerts; `errors` code-scanning). | No release PR merge, publication, or production deployment is authorized. |
| `feat/media-classification-folders` | Baseline | verified | One classifier; four categories; folder precedence/disabling; race-safe project-scoped folder assignment. | PR [#22](https://github.com/klnap/payload-storage-sanity/pull/22) merged as `bdebe74`; required checks passed. | Real Sanity folder schema/revision behavior remains unverified. |
| `refactor/upload-lifecycle` | Classification/folders | verified | One transport-independent finalization path; internal upload remains default; preserve hooks, metadata, folders, dedupe, and failure behavior. | PR [#25](https://github.com/klnap/payload-storage-sanity/pull/25) merged as `90dd1d2`; required checks passed. | Real Sanity failure timing remains mocked locally. |
| `feat/upload-transports` | Upload lifecycle | verified | Versioned protocol; default internal transport; operation-bound tickets and receipts; custom transports supported. | PR [#26](https://github.com/klnap/payload-storage-sanity/pull/26) merged as `66e6595`; required checks passed. | Live external transport verification needs disposable credentials. |
| `feat/cloudflare-worker-cli` | Upload transports | verified | Bounded transfer to fixed Sanity target; signed tickets/receipts; non-destructive scaffold and packed Worker build. | PR [#27](https://github.com/klnap/payload-storage-sanity/pull/27) merged as `3f446f0`; required checks passed. | Live Cloudflare/Sanity verification not run; no deployment performed. |
| `feat/video-media-model` | Classification/folders; upload lifecycle | verified | Persist media classification and available technical metadata. | PR [#28](https://github.com/klnap/payload-storage-sanity/pull/28) merged as `c715ef6`; required checks passed. | Metadata availability varies by asset and Sanity response. |
| `feat/video-poster-lifecycle` | Video media model; upload lifecycle | verified with retention limit | One video document owns one active poster and shared focal coordinates; bound upload lifecycle. | PR [#29](https://github.com/klnap/payload-storage-sanity/pull/29) merged as `ebd90fc`; PR [#30](https://github.com/klnap/payload-storage-sanity/pull/30) fixed scaffold version checks and merged as `a84ea03`; required checks passed. | Obsolete posters are retained. Cross-system exclusivity and reference-race safety are not established, so automatic deletion remains absent. |
| `feat/media-editorial-lifecycle` | Poster lifecycle | in progress | Preserve drafts, versions, references, and media fields during restore; protect historical references. | PR [#32](https://github.com/klnap/payload-storage-sanity/pull/32) updated to `64faa8e`; focused tests and full package unit suite pass locally. Review defects in restore field access, historical labels, version links, and unbounded relationship-version scans now have regression coverage. | CI is running for `64faa8e`. PostgreSQL test cannot run locally: Docker is unreachable and no disposable database URL is configured. |
| `feat/video-consumers` | Video model; editorial lifecycle | in progress | Expose canonical `MediaAsset` and native video consumer through the public API. | PR [#31](https://github.com/klnap/payload-storage-sanity/pull/31) at `f93a35f`; required CI and CodeQL checks passed; focused video consumer tests pass locally. | Combined packed verification after editorial integration remains pending. Context7 lookup was unavailable due monthly quota. |
| Security review and integration verification | Upload transports; Worker; poster lifecycle; editorial lifecycle; consumers | in progress | Review authorization, tickets, replay, SSRF, tenant isolation, retention, and secrets; run backend integration tests. | Independent review found three PR #32 defects; focused regression tests now cover them. Full package unit suite: 703 passed, 32 skipped. Merged main CodeQL checks passed. | Updated PR CodeQL/CI and PostgreSQL integration are pending. Live Cloudflare/Sanity verification was not run; production credentials were not used. |
| `feat/enhanced-media-management-ui` | Backend review and fixes | in progress | Build gallery, stable sidebar behavior, media details, type indicators, video previews, poster timeline, and shared focal editing. | Branch `feat/enhanced-media-management-ui` started from `a84ea03`. Historical branch `fix/gallery-row-containers` remains at `7af3637`; its worktree is missing and no painted-frame trace survives. | Real Payload browser traces must verify intermediate frames; geometry-only tests do not establish animation stability. |
| Final browser verification, documentation, and release readiness | Enhanced UI; all backend workstreams | pending | Verify browser workflows and packed consumers; align docs with shipped behavior; preserve `0.x` controls. | Not run. | Release PR #24 remains open; no npm publication or production deployment. |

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

PRs #22 and #25–#30 are merged. PRs #31 and #32 are the remaining approved
backend feature PRs; #32 must land before #31. The enhanced UI branch started
from current main while those checks run. Update it from main after both PRs
merge, then verify the combined code. Keep release PR #24 open and unpublished.
