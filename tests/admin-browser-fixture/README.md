# Packed Payload admin browser fixture

Disposable Next/Payload application for browser checks against the package artifact. It installs the package tarball produced by `npm pack`; the fixture does not import plugin code from `src/`.

## Requirements

- Bun 1.4.5 (same version pinned by the package)
- Node/npm for `npm pack`
- PostgreSQL database that can be discarded. The database URL is supplied at runtime; the fixture never creates or drops databases.
- Playwright Chromium installed for `@playwright/test`

## Run

From the package repository root:

```sh
./tests/admin-browser-fixture/scripts/pack-install.sh
cd tests/admin-browser-fixture
export DATABASE_URL='postgres://user:password@localhost:5432/payload_storage_sanity_fixture'
bun run seed
bun run dev
```

In another terminal, from the fixture directory:

```sh
DATABASE_URL='postgres://user:password@localhost:5432/payload_storage_sanity_fixture' bun run e2e
```

Set `FIXTURE_URL` when serving on a different origin or port. `PAYLOAD_SECRET` can be set to a fixture-specific secret. The fixture requires `DATABASE_URL` and fails immediately when it is absent. Use only a disposable database: Payload schema push is enabled.

The Sanity API is mocked by the package's stateful `tests/helpers/sanityFixture.ts` response fixture. Browser requests to the Sanity CDN are fulfilled with synthetic PNG bytes by Playwright. Credentials and project identifiers in this app are synthetic; no live service is contacted.

The browser checks seed image, video, audio, and PDF records. They assert gallery view changes, persistent type badges, painted-frame sidebar geometry, video hover playback and cleanup, reduced-motion preview suppression, image-detail preview bounds, non-visual file artwork, and the video poster seek/cancel/explicit-save flow including retry after a failed save. Those checks do not replace live Sanity/Cloudflare tests or the broader upload/editorial lifecycle suite.
