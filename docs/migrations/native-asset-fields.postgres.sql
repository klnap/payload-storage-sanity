-- Run in one transaction before applying the new Payload schema.
-- See postgres-upgrade.md for target selection, preflight and rollback.
DO $migration$
<<native_asset_fields>>
DECLARE
  target record;
  schema_name text := COALESCE(NULLIF(current_setting('pss_migration.schema', true), ''), 'public');
  live_table text := COALESCE(NULLIF(current_setting('pss_migration.live_table', true), ''), 'media');
  versions_table text := COALESCE(current_setting('pss_migration.versions_table', true), '_media_v');
  include_metadata boolean := COALESCE(
    NULLIF(current_setting('pss_migration.include_metadata', true), '')::boolean, false
  );
  allow_missing boolean := COALESCE(
    NULLIF(current_setting('pss_migration.allow_missing', true), '')::boolean, false
  );
  relation text;
  relation_oid oid;
  prefix text;
  legacy_columns text[];
  column_name text;
  archived_count bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);

  IF live_table = versions_table THEN
    RAISE EXCEPTION 'Specify separate live and versions tables';
  END IF;

  FOR target IN
    SELECT table_name, column_prefix
    FROM (VALUES (live_table, ''), (versions_table, 'version_')) AS tables(table_name, column_prefix)
    WHERE table_name <> ''
    ORDER BY table_name
  LOOP
    relation := format('%I.%I', schema_name, target.table_name);
    prefix := target.column_prefix;
    SELECT c.oid INTO relation_oid
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = schema_name AND c.relname = target.table_name
      AND c.relkind IN ('r', 'p');

    IF NOT FOUND THEN
      IF allow_missing THEN
        RAISE NOTICE 'Skipping missing sandbox table %', relation;
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Expected Payload table % does not exist', relation;
    END IF;

    -- Verify the expected upload layout before doing any work.
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute
      WHERE attrelid = relation_oid AND attname = 'id' AND NOT attisdropped
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute
      WHERE attrelid = relation_oid AND attname = prefix || 'mime_type' AND NOT attisdropped
    ) THEN
      RAISE EXCEPTION 'Unexpected Payload upload table layout at %', relation;
    END IF;

    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', relation);

    SELECT array_agg(attname::text ORDER BY attname) INTO legacy_columns
    FROM pg_catalog.pg_attribute
    WHERE attrelid = relation_oid AND NOT attisdropped
      AND substring(attname::text FROM length(prefix) + 1) = ANY (
        ARRAY[
          'media_metadata_width', 'media_metadata_height', 'media_metadata_media_type',
          'media_metadata_duration', 'media_metadata_duration_seconds',
          'media_metadata_poster_asset', 'media_metadata_poster_timestamp',
          'poster_timestamp_seconds'
        ] || CASE WHEN include_metadata THEN ARRAY[
          'metadata_width', 'metadata_height', 'metadata_media_type',
          'metadata_duration', 'metadata_duration_seconds',
          'metadata_poster_asset', 'metadata_poster_timestamp'
        ] ELSE ARRAY[]::text[] END
      )
      AND left(attname::text, length(prefix)) = prefix;

    IF legacy_columns IS NULL THEN
      CONTINUE;
    END IF;

    CREATE SCHEMA IF NOT EXISTS pss_upgrade_archive;
    REVOKE ALL ON SCHEMA pss_upgrade_archive FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS pss_upgrade_archive.native_asset_fields (
      schema_name text NOT NULL,
      table_name text NOT NULL,
      row_id text NOT NULL,
      legacy_values jsonb NOT NULL,
      PRIMARY KEY (schema_name, table_name, row_id)
    );

    IF EXISTS (
      SELECT 1 FROM pss_upgrade_archive.native_asset_fields AS archived
      WHERE archived.schema_name = native_asset_fields.schema_name
        AND archived.table_name = target.table_name
    ) THEN
      RAISE EXCEPTION 'Legacy columns reappeared after archiving %, verify the database before retrying', relation;
    END IF;

    -- Aggregate only the columns about to be retired.
    EXECUTE format(
      'INSERT INTO pss_upgrade_archive.native_asset_fields
         SELECT $1, $2, asset_row.id::text, archived.snapshot
         FROM %s AS asset_row
         CROSS JOIN LATERAL (
           SELECT jsonb_object_agg(fields.key, fields.value) AS snapshot
           FROM unnest($3) AS keys(name)
           CROSS JOIN LATERAL (
             SELECT keys.name AS key, to_jsonb(asset_row) -> keys.name AS value
           ) AS fields
           WHERE fields.value <> ''null''::jsonb
         ) AS archived
         WHERE archived.snapshot IS NOT NULL',
      relation
    ) USING schema_name, target.table_name, legacy_columns;
    GET DIAGNOSTICS archived_count = ROW_COUNT;

    EXECUTE format(
      'ALTER TABLE %s
        ADD COLUMN IF NOT EXISTS %I numeric,
        ADD COLUMN IF NOT EXISTS %I numeric,
        ADD COLUMN IF NOT EXISTS %I jsonb,
        ADD COLUMN IF NOT EXISTS %I numeric',
      relation, prefix || 'width', prefix || 'height',
      prefix || 'poster_sanity_asset', prefix || 'poster_timestamp'
    );

    -- Prefer native fields. For poster timestamps, require a matching source snapshot.
    -- The intermediate poster_timestamp_seconds column already belongs to the native poster.
    EXECUTE format(
      'WITH legacy AS (
         SELECT row_id, legacy_values AS old
         FROM pss_upgrade_archive.native_asset_fields
         WHERE schema_name = $1 AND table_name = $2
       ), candidates AS (
         SELECT row_id,
           COALESCE((old ->> ($3 || ''media_metadata_width''))::numeric,
                    (old ->> ($3 || ''metadata_width''))::numeric) AS width,
           COALESCE((old ->> ($3 || ''media_metadata_height''))::numeric,
                    (old ->> ($3 || ''metadata_height''))::numeric) AS height,
           (old ->> ($3 || ''poster_timestamp_seconds''))::numeric AS native_timestamp,
           COALESCE(old -> ($3 || ''media_metadata_poster_asset''),
                    old -> ($3 || ''metadata_poster_asset'')) AS legacy_poster,
           CASE
             WHEN old ? ($3 || ''media_metadata_poster_asset'')
               THEN (old ->> ($3 || ''media_metadata_poster_timestamp''))::numeric
             WHEN old ? ($3 || ''metadata_poster_asset'')
               THEN (old ->> ($3 || ''metadata_poster_timestamp''))::numeric
           END AS legacy_timestamp
         FROM legacy
       )
       UPDATE %s AS asset_row SET
         %I = COALESCE(asset_row.%I, CASE WHEN candidates.width > 0 AND
           candidates.width::text NOT IN (''Infinity'', ''NaN'') THEN candidates.width END),
         %I = COALESCE(asset_row.%I, CASE WHEN candidates.height > 0 AND
           candidates.height::text NOT IN (''Infinity'', ''NaN'') THEN candidates.height END),
         %I = COALESCE(NULLIF(asset_row.%I, ''null''), candidates.legacy_poster),
         %I = CASE WHEN NULLIF(asset_row.%I, ''null'') IS NULL
           THEN CASE WHEN candidates.legacy_poster IS NOT NULL
             THEN candidates.legacy_timestamp
             ELSE asset_row.%I END
           ELSE COALESCE(asset_row.%I, candidates.native_timestamp,
             CASE WHEN asset_row.%I = candidates.legacy_poster OR
               asset_row.%I ->> ''_id'' = candidates.legacy_poster ->> ''_id''
               THEN candidates.legacy_timestamp END)
         END
       FROM candidates
       WHERE asset_row.id::text = candidates.row_id
         AND (candidates.width IS NOT NULL OR candidates.height IS NOT NULL
           OR candidates.native_timestamp IS NOT NULL OR candidates.legacy_poster IS NOT NULL)',
      relation,
      prefix || 'width', prefix || 'width',
      prefix || 'height', prefix || 'height',
      prefix || 'poster_sanity_asset', prefix || 'poster_sanity_asset',
      prefix || 'poster_timestamp', prefix || 'poster_sanity_asset',
      prefix || 'poster_timestamp', prefix || 'poster_timestamp',
      prefix || 'poster_sanity_asset', prefix || 'poster_sanity_asset'
    ) USING schema_name, target.table_name, prefix;

    FOREACH column_name IN ARRAY legacy_columns LOOP
      EXECUTE format('ALTER TABLE %s DROP COLUMN %I RESTRICT', relation, column_name);
    END LOOP;

    RAISE NOTICE 'Migrated % and archived legacy values for % rows', relation, archived_count;
  END LOOP;
END native_asset_fields;
$migration$;
