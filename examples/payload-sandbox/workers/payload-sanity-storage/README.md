# Cloudflare upload Worker

Optional local example of the package's external upload transport.

Payload authorizes uploads and finalizes media records. The Worker transfers the authorized bytes to Sanity.

Install workspace dependencies from the package root:

```bash
bun install
```

Configure the Worker's private Sanity write token and upload signing secret.

Use the same `SANITY_UPLOAD_SECRET` in Payload and the Worker. Payload and the Worker may use separate Sanity API tokens.

Run from this Worker directory:

```bash
bun run dev
```

Configure the Payload sandbox:

```dotenv
SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787
SANITY_UPLOAD_SECRET=your-private-shared-secret
```

Keep local HTTP restricted to the supported loopback development configuration.

Never expose Sanity write tokens or the signing secret to browser bundles.

Local Wrangler/workerd execution does not establish hosted Cloudflare behavior.

See the [package README](../../../../README.md#upload-transports) for the current transport configuration, CLI, protocol, and deployment contract.
