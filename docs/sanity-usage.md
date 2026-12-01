# Sanity Usage

Sanity Usage adds an icon at the right end of the main collection toolbar.
The icon opens a native Payload drawer in Justified, Grid and List views.
The feature is enabled by default for upload collections managed by the plugin.

## Access

The action and `GET /sanity-storage/usage` under Payload's configured API
prefix require an authenticated user with admin access and unrestricted read
permission on at least one upload collection managed by the plugin. Users whose
read permission is limited to matching rows need an explicit policy to access
project-wide statistics.

Set `admin: { usage: false }` to disable the feature. Set
`admin.usage.access` to replace the default access policy. The callback
receives the actual Payload request and accepts a synchronous or asynchronous
boolean. Return `true` only for users entitled to see usage for the entire
Sanity project.

The plugin uses the existing `SANITY_API_TOKEN` to read the project snapshot
and project details from Sanity. That credential needs read access to the
project's Usage API. An asset upload succeeding does not establish that the
token can read usage. Sanity's Usage reference requires authentication and
does not publish a named permission grant for the snapshot endpoint. Verify the
existing token against that endpoint in your project. A denial appears in the
drawer and is isolated from media operations. The token stays on the server.

## What the drawer reports

The drawer shows **Asset Storage** and **Bandwidth** for the whole Sanity project
across datasets and applications. Hover or focus **Bandwidth** to see its UTC
calendar billing month. The footer shows the most recent measurement time for
the displayed metrics when available. Sanity collects usage periodically.

A known quota adds the used amount, percentage and a progress bar. At 80% the
drawer warns that usage is approaching the quota. At 100% the warning
distinguishes hard limits from billable overages when the applicable policy is
known.

Sanity's public endpoints do not publish project quotas, plan names or the
wire units for storage and bandwidth. The drawer shows usage on the provider's
numeric scale when units are unspecified and omits the bar and percentage when
the quota is unknown. Use **Manage in Sanity** for project plan, quota and
overage details.

## Refreshing

The first open loads data. On reopen, the endpoint rechecks Payload access
before the drawer displays a cached snapshot. A successful snapshot younger
than 60 seconds can be reused. Older snapshots and previous failures trigger
a fetch. **Refresh** requests a new snapshot. The endpoint coalesces concurrent
reads and applies a brief per-process cooldown. The closed drawer does not poll.

During refresh the drawer keeps the previous values visible. A failed refresh
marks those values stale. Access denial clears them. The retrieval time and the
per-metric timestamp reported by Sanity are separate.

See the [Usage API](https://www.sanity.io/docs/http-reference/usage-api),
[Projects API](https://www.sanity.io/docs/http-reference/projects-api) and
[quota and billing documentation](https://www.sanity.io/docs/platform-management/plans-and-payments).
