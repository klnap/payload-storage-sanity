# Sanity Usage

Sanity Usage adds an action to the top-level list of each enabled upload
collection. The action works with Justified, Grid and List and opens a native
Payload drawer. It is enabled by default.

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

- **Asset Storage**, **Bandwidth**, **API Requests**, **API CDN Requests** and
  **Documents** use the documented monthly snapshot. Each metric retains its
  Sanity timestamp when one is returned.
- Usage applies to the whole Sanity project, across datasets and applications.
  The displayed billing period is the UTC calendar month. Sanity meters usage
  periodically. Asset storage and documents are point-in-time metrics.
- The snapshot returns numbers and timestamps. Sanity's reference does not
  specify the wire units for storage or bandwidth, so those two values keep the
  provider's numeric scale. The project endpoint provides a name and status
  flags. The two endpoints do not publish a subscription plan or project
  quotas, so the drawer omits limits, utilization percentages and bars when a
  limit is unknown. Use **Manage in Sanity** for plan, quota and overage details.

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
