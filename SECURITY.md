# Security policy

## Supported versions

Only the latest published version receives security fixes.

The package is pre-1.0.0. Pin an exact version in production and review the changelog and security implications before upgrading.

## Reporting vulnerabilities

Use [GitHub private vulnerability reporting](https://github.com/klnap/payload-storage-sanity/security/advisories/new).

Do not disclose vulnerabilities in public issues.

Relevant reports include:

- Authorization and access-control bypasses.
- Upload ticket or receipt forgery.
- Replay and concurrency failures.
- Webhook verification failures.
- Unsafe remote requests.
- Improper asset deletion or reference handling.
- Credential exposure.
- Release and package integrity issues.

Include affected versions, reproducible conditions, and relevant sanitized evidence.

Do not include real credentials, private application data, or sensitive customer information.

## Security boundaries

Direct Sanity Content Lake asset URLs are public, including assets in private datasets.

Payload access control does not make a known direct Sanity CDN URL private.

Do not use this package as an authenticated private-file delivery system.

Keep Sanity write tokens, synchronization webhook secrets, and transport signing secrets outside browser bundles.

Browser media preparation is not a server-side security validation boundary.

Server mode parses untrusted media using native Sharp or FFmpeg and ffprobe. Keep the selected engines and their runtime libraries patched. Provision executable paths and temporary storage under administrator control, and keep native executables and their libraries outside directories writable by application users. Native processing should run with the Payload application's least-privilege runtime identity.

Physical cropping is not secure redaction.

Automatic remote cleanup requires a dedicated dataset and coordinated participating writers. Disable it for shared datasets or uncertain ownership.

Never bypass unresolved remote deletion safeguards without authoritative positive evidence.

## Dependency security

Applications must audit their own resolved dependency graph, including optional peers and native executables. A passing package verification or a release-specific security exception does not establish that an application is free of vulnerabilities.

### 0.7.1 release scope · 15 December 2026

This scope requires explicit maintainer approval. It is limited to one 0.7.1 publication from the reviewed inputs of PR #52, with the patch Changeset consumed, and expires at 00:00 UTC on 17 December 2026. It grants no deployment authority. The 0.7.0 decision does not apply.

The workspace and production inventories each reproduce the same five findings documented individually below for 0.7.0. The independent audit of the pinned npm 12.2.3 archive reproduces the same 28 findings. Each remains open. No compatible upstream fix was available for the affected chains or the official bundled CLI. The lock, runtime, browser player isolation, dependency declarations and publication workflow are unchanged. The pack validator now rejects the nine screenshots previously required in the archive.

Only the reviewed Monaco configuration without template evaluation and the isolated player imports are covered. Host template processing, provider configuration, untrusted patterns and application deployments are excluded. The CLI can still process malicious archives. Keep untrusted installs on disposable runners without publish rights. Only the preverified repository archive may reach the isolated OIDC job. Preserve source, path, regular-file, SHA-512, signature and provenance checks.

Require the exact tracked-input and audit digests in `scripts/release-risk.mjs`. Revoke on any changed finding, supported fix, new reachable sink, changed privilege, compromised input or failed control. No renewal or environment override is authorized.

### 0.7.0 candidate decision · 14 December 2026

This decision covers only the reviewed 0.7.0 candidate through 20 December 2026 UTC. It expires at 00:00 UTC on 21 December. It grants no publication or deployment authority. The recorded findings remain open. The 0.6.0 decision has no effect on this version.

Both Bun profiles reported the same five advisories. The package now installs next-video for every consumer. The two player entrypoints exclude the affected provider modules from their browser bundles. This evidence does not extend to other entrypoints or applications.

- **DOMPurify 3.4.17** — GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j. Payload UI loads Monaco 0.58.0 through its React wrapper. The inspected sanitizer calls do not enable template mode or evaluate sanitized markup as a template. Reject template evaluation or reparsing into such a sink. Require a supported Monaco update covering both the pinned and embedded copies at 3.5.0 or later.
- **Zod 4.1.11** — GHSA-mrhx-c7xc-m3w5. Vercel Blob resolves OIDC 3.8.10 and CLI config 0.3.1. The inspected player imports do not validate untrusted collections through this path. Reject provider configuration use under this decision. Seek an upstream chain resolving at least 4.6.6.
- **Minimatch 10.2.6** — GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4. Mux provider filename matching can consume excessive resources or misclassify paths. No provider or host-supplied glob is covered. Both next-video 2.8.3 and 2.9.0 require v10. A supported upgrade must reach at least 11.0.8.

The independently audited, SHA-512-pinned npm 12.2.3 archive has 28 findings. These comprise 23 in tar 7.5.22, three in glob 13.0.6 and two in minimatch 10.2.5. The [individual advisory IDs and affected operations](https://github.com/klnap/payload-storage-sanity/blob/v0.6.0/docs/security-0.6.0.md#individual-dispositions) were rechecked against this CLI and the unchanged release workflow. The new decision covers those exact operations and findings only. No supported fixed CLI was available. Recheck for a bundle with tar 8.0.2, glob 14.0.6 and minimatch 11.0.8 or equivalent upstream fixes.

Use only reviewed repository patterns and regular-file archives with verified paths. Process dependency archives only on disposable runners without publish credentials. Keep the privileged job isolated from npm installs. It must verify the source commit and SHA-512 before Trusted Publishing. Keep registry signature and provenance checks. Crafted archive metadata, resource exhaustion or a compromised build could still affect verification or publication.

The separate npm Admin sandbox resolved two additional high findings in Happy DOM 20.14.6 ([import handling](https://github.com/advisories/GHSA-834v-8h66-3h79) and [outbound requests](https://github.com/advisories/GHSA-c8p4-j97h-3vg8)) and one moderate [esbuild development-server finding](https://github.com/advisories/GHSA-67mh-4wv8-2f99) in 0.18.20. Payload rich text imports the Lexical headless root. Its separate DOM subpath loads Happy DOM and was absent from the inspected production routes. Drizzle tooling installed the older esbuild without starting its server. Limit this assessment to isolated fixture builds. Do not process untrusted HTML through that DOM implementation or start the affected server. Require supported paths to Happy DOM 21.0.4 and esbuild 0.25.0 or later before such use. No host advisory is added to the release audit allowance.

The gate binds the package version, manifest, lock, consumed Changesets, tracked sources including README, and complete audit inventories. Any changed input requires fresh review. Revoke for a supported fix, new reachable path, changed privilege, compromised input or failure of a required control. No renewal or override is authorized.

### 0.6.0 release dependency review

The December 7, 2026 pre-release dependency snapshot (package version 0.5.0, intended release 0.6.0) reported 29 unique advisories in five packages: 22 high, six moderate, and one low. The production audit profile reported five advisories, two high. Updating the Worker tooling to Wrangler 4.171.0 resolved the recorded `ws` advisory ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)); the remaining findings were not resolved by compatible upstream updates available to the reviewed snapshot.

| Package     | Findings in review | Dependency context                                                    |
| ----------- | -----------------: | --------------------------------------------------------------------- |
| `tar`       |                 21 | Bundled in the pinned npm release tooling; archive processing in CI   |
| `glob`      |                  2 | Bundled in the pinned npm release tooling                             |
| `minimatch` |                  3 | npm tooling and optional next-video provider dependencies             |
| `dompurify` |                  2 | Payload UI dependency chain through Monaco Editor                     |
| `zod`       |                  1 | Optional next-video dependency chain through Vercel CLI configuration |

The production-profile findings were:

| Advisory                                                                 | Locked version     | Severity in the recorded audit | Patched version |
| ------------------------------------------------------------------------ | ------------------ | ------------------------------ | --------------- |
| [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) | `dompurify@3.4.17` | High                           | 3.5.0           |
| [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q) | `dompurify@3.4.17` | Moderate                       | 3.4.18          |
| [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | `zod@4.1.11`       | High                           | 4.6.6           |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `minimatch@10.2.6` | Moderate                       | 11.0.1          |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | `minimatch@10.2.6` | Moderate                       | 11.0.8          |

The reviewed package does not directly import these five affected libraries. The reviewed native Player and BackgroundPlayer browser bundles did not include the affected next-video provider dependencies. The reviewed Monaco configuration did not enable DOMPurify's affected `SAFE_FOR_TEMPLATES` mode. These are limited observations of the reviewed paths, not a claim that the vulnerable functionality is unreachable in a consumer application. npm's bundled archive dependencies are used in release tooling and present a supply-chain risk even though they are not shipped as plugin runtime dependencies.

Use compatible patched upstream versions when they become available. Audit and constrain untrusted inputs in application code, and do not assume that optional provider or CLI paths are safe because they are absent from a reviewed browser bundle. Avoid unsupported major-version dependency overrides solely to suppress audit findings.

### 0.6.0 candidate audit

The December 10, 2026 production audit reports two high and three moderate findings, matching the five advisory IDs above. Consumers resolve these transitive paths through their Payload Admin and optional next-video peers.

| Installed path                                                                                        | Affected ranges                          | Compatible remediation status                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@payloadcms/ui@3.94.1 → @monaco-editor/react@4.7.0 → monaco-editor@0.58.0 → dompurify@3.4.17`        | `<3.4.18` and `<3.5.0`                   | DOMPurify 3.5.0 fixes both. Monaco pins 3.4.17, including in the reviewed preview build. Moving Payload UI to 3.95.0 keeps the same Monaco wrapper and requires a coordinated Payload upgrade. |
| `next-video@2.8.3 → @vercel/blob@2.9.0 → @vercel/oidc@3.8.10 → @vercel/cli-config@0.3.1 → zod@4.1.11` | `<4.6.6`                                 | CLI config 0.3.8 accepts Zod 4.6.6 and later within v4. OIDC 3.8.10 pins CLI config 0.3.1, and Blob 2.9.0 requires OIDC v3. next-video 2.9.0 retains the same Blob range.                      |
| `next-video@2.8.3 → minimatch@10.2.6`                                                                 | `>=7.0.0 <11.0.1` and `>=7.4.0 <=11.0.7` | Minimatch 11.0.8 fixes both. next-video 2.8.3 and 2.9.0 use `^10.0.3`. Changing that range crosses the provider's supported major version.                                                     |

The Monaco path is relevant to applications that load its HTML sanitization code. The optional next-video paths serve Vercel CLI configuration and Mux provider filename matching. The affected modules were absent from the audited Payload Admin browser graph. Other consumer entrypoints can load them.

### npm release toolchain

Bun manages the workspace. CI provisions the official npm 12.2.3 archive outside the workspace and verifies its pinned SHA-512 before extracting it. npm remains the tool for pack verification, npm consumer installs, Trusted Publishing, and registry signature and provenance checks. The workflow audits the npm bundle separately from the Bun dependency graph and requires that audit before release packing.

The official npm 12.2.3 archive contains tar 7.5.22, glob 13.0.6, and minimatch 10.2.5. The December 10, 2026 bundled-version audit found 28 distinct advisories across those packages, with 22 high and six moderate. The earlier workspace audit modeled npm's nested dependencies and missed a glob advisory that affects the installed copy. npm 11.21.3 has the same 28 findings. Compatible official npm releases still ship affected versions. The fixes for the complete sets are tar 8.0.2, glob 14.0.6, and minimatch 11.0.8. The relevant [npm issue](https://github.com/npm/cli/issues/10299) and [dependency update PR](https://github.com/npm/cli/pull/10405) were open at qualification time.

Consumer verification and post-publication verification run with read-only repository permissions. Trusted Publishing uses an isolated OIDC job and checks the packed artifact's SHA-512 and source commit before npm processes it. These controls limit the inputs and privileges of the publish job. npm still parses archive data during that job, and consumer tests and registry verification install dependency archives. The CLI audit remains mandatory.

### Time-limited decision for 0.6.0

On 14 December 2026 the delegated release authority accepted the five consumer findings above only for the reviewed workspace and the 28 CLI findings individually assessed in [the release record](https://github.com/klnap/payload-storage-sanity/blob/v0.6.0/docs/security-0.6.0.md). This changes the earlier clean-only requirement. Known findings remain visible and are not clean audits.

The exception expires at 00:00 UTC on 27 December 2026. It applies only to this package, version, reviewed tracked inputs and exact audit inventories. Any different nonempty report, failed audit execution, changed inputs or failed player isolation blocks qualification. Revoke immediately for a supported fix, new reachable sink, changed privileges or compromised input. No renewal or environment override is authorized.

Monaco must continue to avoid template evaluation of sanitized HTML. The reviewed player imports exclude provider code. No exception applies to host-supplied template processing, provider configuration, glob construction or application deployments. The separate PostgreSQL fixture also resolved esbuild 0.18.20 via Drizzle tooling. [Its development server](https://github.com/advisories/GHSA-67mh-4wv8-2f99) was never started. Do not use that affected server. Require a supported dependency path to esbuild 0.25.0 or later before doing so.

The pinned CLI may process untrusted dependency archives only on disposable runners without publication credentials. Denial of service and compromise of a verification process remain possible. The OIDC job is confined to the reviewed repository and preverified release artifact. It does not run npm install. The privileged npm publish command still parses the repository-generated tarball. The pack job validates its paths, entry types, package identity and integrity and exercises that archive in consumers. The publish job independently compares its SHA-512 with the pack job output and verifies the source commit. A compromised build remains a residual risk. Source, digest, regular-file and path validation, isolated jobs, read-only consumer verification and registry signatures remain required. Reject unreviewed archive sources or changes to these boundaries.
