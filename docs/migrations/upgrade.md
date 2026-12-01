# Upgrade from 0.3.x

This guide covers the changes on the development line planned for 0.4.0. Fresh installations
start with the current schema. Existing installations should rehearse the upgrade against a copy
of their media data and version history before changing production.

## Update the application

1. Check the [package dependency ranges](../../README.md#requirements-and-limitations)
   against your Payload app. In populated relationships, replace `MediaAsset` with `Asset`,
   or use the MIME-specific
   `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` types when the caller knows the
   media type. Change `populate.preset: 'consumer'` to `'default'`. Review frontend queries that
   read legacy nested metadata, provider snapshots, or poster timestamps from populated
   relationships. [Current response shape](../media-population.md)
2. Update direct callers and Sanity webhook URLs to use the `/sanity-storage` namespace under
   Payload's configured API base. Remove `sync.basePath`, `sync.webhook.path`, and
   `sync.reconcile.path`. Upgrade the bundled Worker and Payload together, and request fresh
   tickets for pending uploads. Custom transport endpoints keep their configured URL and must
   claim using each ticket's signed `claimEndpoint`. [Route reference](../configuration.md#plugin-api-routes)
3. Regenerate the Payload admin import map and types. In custom admin integrations, replace
   `MediaAssetUpload` with `AssetUpload`. Use the built-in References view in place of
   `MediaUsageInspector`. The separate `MediaMetadataInspector` was removed. Replace any explicit
   `/styles/admin-tailwind.css` import with `/styles/admin.css`. Standard integrations load
   the stylesheet automatically. [Public entrypoints](../configuration.md#public-package-entries)
4. Review the [default optimization policy](../asset-optimization.md). Set `optimization: false`
   before deployment if new Admin uploads should keep their original bytes by default.

## Preserve data and prepare rollback

For PostgreSQL, apply the [native asset fields migration](./postgres-upgrade.md) **before**
enabling the new schema. It moves legacy dimensions and posters in live and historical rows
and archives retired values. Prepare and review the remaining app schema migration separately.

The package ships a PostgreSQL migration. On another database adapter, plan and verify the
equivalent migration for your schema, including draft and version records, before upgrading.

Keep a pre-upgrade backup and the matching application build. Verify reads, references, posters,
drafts, and restores before reopening writes. If you roll back after writes have resumed,
reconcile those writes before restoring the backup. A database restore changes Payload records
only. Files already uploaded to Sanity can still exist and URLs can remain accessible.
[Asset lifecycle](../asset-lifecycle.md#lifecycle)
