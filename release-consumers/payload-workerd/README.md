# Packed Payload in local workerd

This disposable business smoke fixture runs against PostgreSQL through Wrangler's local Hyperdrive
binding. Sanity upload and CDN crop responses are fixtures. It has no admin UI, and its test route
creates records and intercepts CDN fetches. Use it only on loopback with a disposable database.

1. Build and pack the repository, then copy this directory to a temporary location. Replace
   `__PSS_TARBALL__` in its manifest with the absolute file URL of the tarball and run `bun install`.
2. Generate a small valid MP4 with FFmpeg, for example
   `ffmpeg -f lavfi -i color=green:s=64x48:d=1 -c:v libx264 -pix_fmt yuv420p sample.mp4`.
3. From the temporary directory, build with `bunx opennextjs-cloudflare build`.
4. With `PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL` set to the disposable database, run
   `PAYLOAD_FORCE_DRIZZLE_PUSH=true node seed.mjs`. Set
   `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` to that same URL, then run
   `bunx wrangler dev --local --ip 127.0.0.1 --port 8941`.
5. Run `curl --fail-with-body --data-binary @sample.mp4 http://127.0.0.1:8941/api/check`.
   Expect seven steps in the JSON response. Start with a fresh database for each run.

The fixture keeps the installed Payload packages on the same version. Its poster flow uses the
plugin route `/api/sanity-storage/poster/media/:id`. The ordinary signed upload
Worker is tested independently by `bun run test:cloudflare-worker`.
