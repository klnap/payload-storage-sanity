# Upgrade existing PostgreSQL installations

This plugin version adds the hidden `sanity-storage-asset-cleanup` collection as a durable
post-commit deletion outbox. Generate and apply the normal Payload database migration for this
collection before deploying with `deleteSanityAssets` enabled. The native asset field SQL below is a
separate migration for older versions and does not create the cleanup collection. No migration or
plugin initialization deletes Sanity assets.

## Add the cleanup outbox

1. Stop all application writers and cleanup executors for the dataset. Establish the outcome of
   any previously submitted deletion before enabling writers that do not honor its outbox block.
2. Keep the existing Payload migration history. With the new plugin configured and schema push
   disabled, generate the next migration with Payload's `migrate:create`. Verify that the outbox
   change creates the hidden collection and its indexes without rewriting media rows.
3. Apply the migration with Payload's `migrate`. Start the updated application with schema push
   disabled. Verify existing media references and outbox availability before resuming writes.
4. If the migration fails, inspect the migration ledger and schema before retrying. PostgreSQL
   rolls back the migration's uncommitted DDL. Keep the outbox and its records through rollback
   whenever a deletion could remain in flight. Recover the exact operation before allowing an older
   application to write the same asset identity.

The separate native-field SQL below applies only to installations that still use the legacy media
fields. A current media schema needs only the generated outbox migration. Fresh installations can
generate their initial Payload schema directly.

## Preflight

1. Stop application writes and disable Payload schema push during the upgrade. Keep the old
   application and its generated migrations available for rollback.
2. Take a consistent schema-and-data backup and confirm you can restore it. Rehearse on a copy
   before scheduling the deployment. Compare live and version row counts and record representative
   main Sanity asset IDs and poster IDs, including a draft with a different poster.
3. Identify the physical table names from the current database or generated Drizzle schema.
   Payload defaults to `media` and `_media_v` for the `media` collection. Use the actual schema,
   configured `dbName` and versions table suffix for custom collections.

## Apply the data migration

Run as a database migration role with permission to alter the target tables and create the archive
schema. Put the target settings in a small SQL file, for example `asset-upgrade-target.sql`:

```sql
SET LOCAL pss_migration.schema = 'public';
SET LOCAL pss_migration.live_table = 'media';
SET LOCAL pss_migration.versions_table = '_media_v';
SET LOCAL pss_migration.include_metadata = 'false';
```

Set `pss_migration.versions_table` to an empty string only for a collection with no version table.
Use one target file per managed upload collection. By default the script handles the previous
`media_metadata_*` columns and `poster_timestamp_seconds`. If you ran an intermediate build that
used a plugin-owned `metadata_*` group, set `pss_migration.include_metadata` to `true` for that collection
after confirming those columns belong to the plugin.

```sh
psql --set=ON_ERROR_STOP=1 --single-transaction \
  --file=asset-upgrade-target.sql \
  --file=node_modules/@klnap/payload-storage-sanity/docs/migrations/native-asset-fields.postgres.sql
```

Use the connection options or PostgreSQL service configured for that database. To upgrade several
collections in one transaction, repeat both `--file` arguments for each collection. The script stops
if an expected table is absent, the upload-table layout differs, or an exclusive lock can't be
acquired within five seconds.

The script keeps existing native dimensions and fills null values from positive, finite legacy
measurements. It copies the complete poster snapshot and its associated timestamp per row.
When both poster layouts exist, the native snapshot wins. A legacy timestamp can fill a missing
native timestamp only for the same poster. The SQL works directly on existing live and
version rows. It leaves document IDs, draft status, history timestamps, relationship tables,
the primary Sanity snapshot and remote assets alone.

The transaction archives retired values in `pss_upgrade_archive.native_asset_fields` before dropping
the explicitly recognized columns. Keep this archive private because it can contain Sanity metadata.
The plugin reads only the new schema. A rerun after successful completion skips tables whose retired
columns are gone.

## Verify and roll back

1. Compare counts, snapshot IDs, poster IDs and timestamp pairs against the backup. Check both the
   latest draft and published history. Confirm native dimensions were filled where expected.
2. Apply your application's generated Payload schema migration for remaining changes and regenerate
   Payload types and the admin import map. Review generated DDL for obsolete enum cleanup and
   any additional changes before applying it.
3. Confirm reads, drafts and version restoration in the upgraded environment before reopening
   writes. Retain the backup and archive for your rollback window. Export or remove the archive
   once the upgrade is accepted under your retention policy.

An error in the SQL transaction rolls back its changes. To roll back a completed upgrade,
restore the pre-upgrade backup and redeploy the matching application build. If the upgraded
application has already accepted writes, reconcile those writes before restoring. The archive
preserves the retired values for inspection and recovery.
