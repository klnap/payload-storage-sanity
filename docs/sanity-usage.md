# Sanity Usage

Sanity Usage adds an icon at the right end of the main collection toolbar.
The icon opens a native Payload drawer in Justified, Grid and List views.
The feature is enabled by default for managed upload collections using the
standard list. Payload displays this toolbar slot at desktop widths. Existing
custom list components retain ownership of their own toolbars.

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
from Sanity. That credential needs read access to the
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

A known quota adds the included amount, percentage and a progress bar. At 80% the
drawer warns that usage is approaching the quota. At 100% the warning
distinguishes hard limits from billable overages when the applicable policy is
known.

Usage is displayed in decimal units (1 GB = 1,000,000,000 bytes). The
Usage API reference leaves the wire units unspecified. A read-only comparison
with Sanity Manage confirmed the byte scale for these two metrics.

## Included quotas

The public Usage and Projects APIs do not expose the project's applicable
plan or quotas. With the default configuration, including in the sandbox,
the drawer shows measured usage for any Sanity plan. **Manage in Sanity**
shows the project's effective quotas. If you also want percentages in
Payload, confirm the applicable quota there before configuring it:

```ts
admin: {
  usage: { plan: 'free' },
},
```

The `'free'` and `'growth'` presets use the published base quotas from
[Sanity pricing](https://www.sanity.io/pricing). For add-ons or custom plans,
set the applicable amounts in bytes. Per-metric overrides take precedence
over a preset and can also be used without one. Presets and overrides are
static configuration. Update or remove them after plan or add-on changes.
Sanity can prorate effective quotas when a plan changes during a billing month.

```ts
admin: {
  usage: {
    quotas: {
      assets: { bytes: 500_000_000_000, behavior: 'billable-overage' },
      bandwidth: { bytes: 500_000_000_000, behavior: 'billable-overage' },
    },
  },
},
```

The amounts above are examples. Set `behavior` to `'hard-limit'` or
`'billable-overage'` only if it matches your plan. Omitting it uses a neutral
warning when usage approaches or reaches the included amount.

## Refreshing

The first open loads data. On reopen, the endpoint rechecks Payload access
before the drawer displays a cached snapshot. A successful snapshot younger
than 60 seconds can be reused. Older snapshots can trigger a read when the
drawer opens. **Refresh** requests fresh data. The endpoint coalesces concurrent
reads and reuses a recent successful snapshot during a short cooldown. It reports
local throttling separately from upstream Sanity rate limiting. The drawer
respects `Retry-After` before allowing manual retry and does not poll.

During refresh the drawer keeps the previous values and measurement time
visible. A failed refresh with visible data shows one toast. If no data is
available, the drawer shows an error and retry action. Access denial clears
cached values.

See the [Usage API](https://www.sanity.io/docs/http-reference/usage-api),
[Projects API](https://www.sanity.io/docs/http-reference/projects-api) and
[quota and billing documentation](https://www.sanity.io/docs/platform-management/plans-and-payments).
