# Next.js consumer example

This App Router app consumes the package through a local Bun workspace link. It reads the latest
`Frontend Playground` global from the Payload sandbox and displays its image and video both as
backgrounds and as regular media with the package's `SanityImage` and `SanityVideo` components.

From the package root:

```sh
bun install
bun run dev
```

`bun run dev` also works from `examples/payload-sandbox`. It starts PostgreSQL, Payload Admin at
<http://127.0.0.1:4700/admin>, and the Next.js consumer at <http://127.0.0.1:4800>. In Admin, open
the **Frontend Playground** global and select:

- **Image** — an image media document used in both the background and inline image examples
- **Video** — a video media document used in both the background and player examples

The consumer reads the global from Payload on each request, so edits show after refreshing the
Next.js page. Uploading new media to Sanity still requires valid credentials in the sandbox's
`.env.local`. Video playback depends on browser codec support.

The sandbox uses the default `Asset` projection for the Media collection. To inspect the
response, open `/api/globals/frontend-playground?depth=1&locale=en` on the Payload server.

The Next.js server waits for the Payload preview endpoint before starting. If Payload asks about a
schema change, answer the prompt in the Payload task in the Turbo UI.
