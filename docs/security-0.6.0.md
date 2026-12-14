# 0.6.0 security decisions — 14 December 2026

All listed IDs are accepted individually under the deadline, scope and revocation rules in SECURITY.md. Expiry is 2026-12-27 00:00 UTC. No other version or deployment inherits this decision.

## Consumer paths

## Exact paths and evaluated use

* **A** — Payload sandbox → @payloadcms/ui 3.94.1 → @monaco-editor/react 4.7.0 → monaco-editor 0.58.0 → dompurify 3.4.17, including Monaco’s embedded 3.4.17. Editor content can be untrusted. Inspected callers do not enable SAFE_FOR_TEMPLATES or feed reparsed markup to a template evaluator. A dependency override leaves embedded code unchanged.
* **B** — Payload sandbox or Next consumer → next-video 2.8.3 → @vercel/blob 2.9.0 → @vercel/oidc 3.8.10 → @vercel/cli-config 0.3.1 → zod 4.1.11. The CLI configuration dependency pins this version.
* **C** — Payload sandbox or Next consumer → next-video 2.8.3 → minimatch 10.2.6. The supported major is 10. Both B and C cover only next-video/player and next-video/background-player. Neither inspected player bundle includes these dependencies. Untrusted media does not flow to the identified calls.

## Individual decisions

| Advisory | Scope | Reachability, control and residual risk | Recommendation and specific invalidation |
|---|---|---|---|
| [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q) moderate | A only | Malformed forms or orphan end tags can recombine template delimiters. The required option and evaluation chain were absent. Downstream template reuse could enable editor script execution. | Conditional acceptance while neither sink exists. Recheck on sanitizer or parser changes. First fix 3.4.18. |
| [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) high | A only | Nested forms survive the earlier fix. No enabled template mode or second parse into an evaluator was observed. A host adding this flow risks Admin script execution. | Require explicit confirmation of no template sink before accepting. Invalidate on renderer changes. Require 3.5.0 including embedded code. |
| [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) high | B only | Local CLI JSON has no demonstrated affected constrained collection. Oversized untrusted collections could exhaust memory if such validation becomes reachable. | Conditional acceptance for player imports only. Invalidate on provider use or externally writable configuration. Fix 4.6.6. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) moderate | C only | Even the separate Mux call uses default optimization level 1. Untrusted globs at level ≥2 could exhaust CPU or memory. | Conditional acceptance for players only. Invalidate on new glob callers or optimization changes. Fix 11.0.1. |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) moderate | C only | Players never call escape. Mux uses direct matching. Untrusted literals passed through escape could select unintended files in downstream code. | Conditional acceptance for players only. Invalidate on literal escaping or file selection changes. Fix 11.0.8. |


The Admin caller review found no template sink. Provider code remains outside both player bundles. The additional packed host finding is @payloadcms/db-postgres 3.94.1 → drizzle-kit 0.31.7 → @esbuild-kit/esm-loader 2.6.5 → @esbuild-kit/core-utils 3.3.2 → esbuild 0.18.20. GHSA-67mh-4wv8-2f99 requires serving content with the affected esbuild server. The fixture runs TypeScript and Payload without that server. Accept this host-only finding on that condition. The frozen workspace audit is separate.

## Official npm 12.2.3

Accept each listed finding only for the checksum-pinned CLI and existing Linux release workflow. The decision relies on trusted repository files, bounded reviewed workspace patterns and the verified regular-file release archive in the privileged job. Dependency downloads execute in unprivileged ephemeral jobs. Compromise of an upstream dependency can still disrupt verification. A successful test does not prove the absence of that risk. No arbitrary user archive or CLI pattern is admitted to the publish job.

## Workflow evidence

- The setup script verifies SHA-512 before extraction with system tar. The findings below affect the npm bundle used later. They are separate from the published library dependency graph.
- npm-packlist/lib/index.js:352 calls globSync. @npmcli/map-workspaces/lib/index.js:111–128 uses ignore rules, glob and minimatch. glob/dist/commonjs/glob.js:154 and ignore.js:37 enable optimization level 2. Source checkout and workspace patterns are relevant to CI.
- pacote/lib/dir.js:86 creates archives. pacote/lib/file.js reads local tarball manifests by extracting them. pacote/lib/fetcher.js:389 calls tar.x and its filter at line 432 rejects Link types. tar/dist/commonjs/parse.js:236 applies the filter before unpack.js:607 reserves paths. The filter limits direct symlink extraction but cannot protect earlier parsing or every non-link metadata case.
- npm lib/commands/publish.js:114–123 packs and lists contents via lib/utils/tar.js:57. The isolated OIDC job checks artifact SHA-512 and source commit. The project validator allows only regular files in approved paths. These controls narrow candidate inputs. They cannot rule out parser differences or protect every dependency archive consumed by matrix and registry verification installs. Findings describe potential paths, with no claim of successful exploitation.

## Individual dispositions

Each row is included in the mandatory CLI audit fingerprint. The fix column gives the advisory-specific upstream floor. Installing individual replacement modules inside npm is outside the proposed remedy.

| Advisory | Bundled dependency | Severity | Fixed upstream | Workflow assessment |
|---|---|---|---|---|
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | glob 13.0.6 | moderate | 14.0.2 or 13.0.7 | Cancellation may leave traversal running. The packlist call uses synchronous glob without AbortSignal. No cancellation-dependent control identified. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | glob 13.0.6 | moderate | 14.0.6 | Ignore brace expansion can consume excess CPU. Workspace discovery passes ignore rules. Reviewed patterns are repository-controlled. Reassess untrusted workspace changes. |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | glob 13.0.6 | moderate | 14.0.6 | Absolute ignore rules can fail in brace-containing working directories. Ordinary runner paths and relative ignores reduce exposure. File allowlisting still matters. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | minimatch 10.2.5 | moderate | 11.0.1 | Pattern amplification can exhaust memory. Glob and its ignore implementation select optimization level 2. Workspace patterns are reachable and must remain trusted. |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | minimatch 10.2.5 | moderate | 11.0.8 | Escaped literals may overmatch or undermatch. Direct matching exists, but reliance on escape for literal authorization was not identified. |
| [GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm) | tar 7.5.22 | high | 8.0.0 | Synchronous extraction hangs after a failed entry. The inspected pacote extractor is asynchronous. The synchronous prerequisite was not observed. |
| [GHSA-wpwg-r92p-fjjh](https://github.com/advisories/GHSA-wpwg-r92p-fjjh) | tar 7.5.22 | high | 8.0.0 | Name truncation differences can cause inconsistent paths or crashes. Both listing and extraction parse names. Exposure remains for malformed archives. |
| [GHSA-rgjp-p5j7-w36x](https://github.com/advisories/GHSA-rgjp-p5j7-w36x) | tar 7.5.22 | high | 8.0.0 | PAX record splitting can drop attributes or alter interpreted names. Shared parser reached by listing and extraction. Require trustworthy archives. |
| [GHSA-qv2w-fc3h-pm27](https://github.com/advisories/GHSA-qv2w-fc3h-pm27) | tar 7.5.22 | high | 8.0.0 | PAX size propagation can desynchronize metadata parsing. Both consumers and publication inspect archives. Structural validation reduces candidate risk. |
| [GHSA-p96f-8xj2-g85p](https://github.com/advisories/GHSA-p96f-8xj2-g85p) | tar 7.5.22 | moderate | 8.0.0 | Pending PAX sizes can hide metadata as files. Listing and extraction can disagree with other tools. The regular-file check alone cannot prove parser agreement. |
| [GHSA-mpg7-vg3p-wc3m](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m) | tar 7.5.22 | high | 8.0.0 | PAX record injection can change entry attributes. Archive creation and parsing are relevant. Controlled source paths reduce exposure. Third-party archives remain. |
| [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4) | tar 7.5.22 | high | 8.0.0 | Nested symlink traversal may escape the destination. Pacote rejects Link entries before filesystem work. The direct link creation path is reduced. |
| [GHSA-jmj2-9c5q-vw73](https://github.com/advisories/GHSA-jmj2-9c5q-vw73) | tar 7.5.22 | high | 8.0.0 | Trailing dot path normalization can change symlink containment. Link filtering and the regular-file release rule limit the required extraction path. |
| [GHSA-hqgx-p3r3-2cfg](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg) | tar 7.5.22 | high | 8.0.0 | Backslash interpretation can break POSIX symlink containment. Linux is relevant, but filtered link entries limit direct exposure. |
| [GHSA-gvrf-jx37-rjv5](https://github.com/advisories/GHSA-gvrf-jx37-rjv5) | tar 7.5.22 | high | 8.0.0 | An earlier archive link can affect later parent traversal. Pacote filters links. No accepted link chain identified in the checked path. |
| [GHSA-6wwr-g865-f46r](https://github.com/advisories/GHSA-6wwr-g865-f46r) | tar 7.5.22 | high | 8.0.0 | A nested symlink target can resolve outside the extraction root. The link filter removes the required entry type on the reviewed path. |
| [GHSA-4pf9-5fpx-xmr6](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6) | tar 7.5.22 | high | 8.0.0 | An archive symlink chain can redirect the target. The filter blocks link creation in normal pacote extraction. Other extractors need separate review. |
| [GHSA-3wwj-8j6r-q339](https://github.com/advisories/GHSA-3wwj-8j6r-q339) | tar 7.5.22 | high | 8.0.0 | Chained symbolic links can resolve outside the destination. Pacote rejects links and the candidate validator rejects nonregular entries. |
| [GHSA-98v3-7xjr-fg83](https://github.com/advisories/GHSA-98v3-7xjr-fg83) | tar 7.5.22 | high | 8.0.0 | Async path reservations can deadlock on overlapping link and entry paths. Link filtering helps. Metadata on accepted entries still requires scrutiny. |
| [GHSA-ffhw-4r4q-5cwv](https://github.com/advisories/GHSA-ffhw-4r4q-5cwv) | tar 7.5.22 | high | 8.0.0 | Global PAX link metadata can confuse entry interpretation. Parsing precedes type filtering. Header processing remains exposed even with a regular-file policy. |
| [GHSA-7c32-79xj-j3jp](https://github.com/advisories/GHSA-7c32-79xj-j3jp) | tar 7.5.22 | high | 8.0.2 | Reservation bookkeeping can exhaust CPU or memory on unusually costly paths. Async extraction is reachable for dependency archives and local tarball inspection. |
| [GHSA-72fp-85cc-g945](https://github.com/advisories/GHSA-72fp-85cc-g945) | tar 7.5.22 | high | 8.0.0 | A zstd header can crash runtimes lacking native support. The pinned Node 24.22.3 exposes createZstdDecompress. The missing-runtime condition was absent. |
| [GHSA-ph3c-p786-j4rp](https://github.com/advisories/GHSA-ph3c-p786-j4rp) | tar 7.5.22 | high | 7.5.24 | Nonfinite PAX sizes can cause entry loss or a crash. Shared parser reached before file selection. The individual 7.x fix leaves other blockers. |
| [GHSA-xm6h-2993-3ch9](https://github.com/advisories/GHSA-xm6h-2993-3ch9) | tar 7.5.22 | high | 8.0.0 | Deep link targets can amplify reservation memory. Explicit links are filtered. A path reaching reservation via other accepted metadata remains a residual concern. |
| [GHSA-9hmx-4f52-v64x](https://github.com/advisories/GHSA-9hmx-4f52-v64x) | tar 7.5.22 | high | 8.0.0 | Buffered decompression and entry queuing can exhaust memory within ratio limits. Parsing compressed dependencies and release contents remains relevant. |
| [GHSA-9239-v992-p74f](https://github.com/advisories/GHSA-9239-v992-p74f) | tar 7.5.22 | high | 8.0.0 | Insufficient decompression bounds can exhaust memory. Neither authenticated bytes nor disabled lifecycle scripts guarantee safe expansion. |
| [GHSA-5qxq-cgm8-6j7r](https://github.com/advisories/GHSA-5qxq-cgm8-6j7r) | tar 7.5.22 | high | 8.0.0 | Async extraction can exhaust memory handling deep symlink targets. Link filtering reduces this particular trigger. Parser and reservation budgets remain relevant. |
| [GHSA-343g-5v7x-x325](https://github.com/advisories/GHSA-343g-5v7x-x325) | tar 7.5.22 | high | 8.0.0 | Unbounded link metadata can amplify path bookkeeping. Inspect accepted metadata as well as entry type. The filter alone does not establish safety. |

## Supported routes

[Trusted Publishing requirements](https://docs.npmjs.com/trusted-publishers/) include npm 11.5.1+ and Node 22.14.0+. The [official npm registry](https://registry.npmjs.org/npm) returned 38 stable versions from 11.5.1 onward. Every version declares bundled tar in the 6.x or 7.x line. At least one current advisory covers every tar version below 8.0.0. Both current lines, npm 11.21.3 and 12.2.3, select tar ^7.5.22, glob ^13.0.6 and minimatch ^10.2.5. This is a manifest screen across 38 versions, with the full audit performed on the pinned CLI. npm 10 falls below the supported OIDC minimum. A Node upgrade alone leaves the bundled dependencies in place.
