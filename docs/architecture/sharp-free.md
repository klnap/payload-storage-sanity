# Image processing without Sharp

Sharp is optional in Payload 3. Payload uses it for native server-side image transformations
such as generating `imageSizes`, applying `resizeOptions` or `formatOptions`, and processing
native crops. The host app must provide Sharp when it uses those native operations.
[Payload upload configuration](https://payloadcms.com/docs/upload/overview)

## Where each operation runs

| Layer | Responsibility |
| --- | --- |
| Browser | Prepares eligible new and replacement Admin images and videos. It handles local video crops, poster generation, focal point remapping, and image crop previews. |
| Payload | Handles access, records, native metadata, uploads or signed finalization, and relationship protection. It also applies a saved-image crop through host Sharp when configured, or the bounded Sanity CDN crop path on supported PostgreSQL setups. Managed collections generate no Payload image-size derivatives. |
| Sanity | Stores the prepared bytes. The Image CDN serves requested dimensions, crop, quality, and format. |
| Optional Cloudflare Worker | Streams authorized upload bytes to Sanity. |

Without host Sharp, the server can also crop an existing Sanity JPEG, PNG, or WebP through
the transaction-capable PostgreSQL path. That path requests a bounded crop from the Sanity
Image API and writes the result through the existing adapter. [Crop workflow and limits](../media-admin.md#crop)

A host can still configure Sharp for native transformations on other Payload collections or
for supported native options on managed collections. The plugin's [automatic preparation](../asset-optimization.md)
applies to the browser. Ordinary API uploads use the bytes provided by the caller, subject to
the app's server-side configuration.

## Runtime scope

Keeping native image binaries out of the plugin's required dependencies removes one deployment
constraint for runtimes such as Cloudflare Workers. The optional Worker uses a dedicated
transport entrypoint. A full Payload application has separate runtime requirements, including
its Next.js configuration, database adapter, and other dependencies. Check those requirements
before choosing a host. [Cloudflare Workers Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
