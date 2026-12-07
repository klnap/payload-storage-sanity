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

The recorded 0.5.0 release dependency snapshot included a high-severity advisory affecting a transitive `zod@4.1.11` dependency in the optional video-enabled installation graph.

The recorded dependency path passed through next-video, `@vercel/blob`, `@vercel/oidc`, and `@vercel/cli-config`.

The reviewed native Player and BackgroundPlayer browser bundles did not include that vulnerable dependency path. The affected dependency nevertheless remained installed.

This historical finding does not establish the security of unrelated next-video CLI or Blob API usage, nor the current status of later dependency resolutions.

Review the resolved application dependency graph and the relevant [upstream advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).

Do not interpret the absence of a dependency from a reviewed browser bundle as proof that the complete installation is unaffected.
