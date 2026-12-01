# Media references and integrity

The deletion guard stops accidental deletion of media that is still used by content. Before a media
document is deleted, the plugin checks supported relationships and embedded media references.

**Deletion protection** is on by default (`preventDeleteWhenReferenced: true`). Deleting a product image
still used by an article, a landing page, or a global such as site settings is blocked until those
references are removed.

The guard checks supported references across:

- Upload and relationship fields in collections and globals.
- Supported rich-text media references.
- Published documents, drafts, and historical versions. A reference from any of these blocks deletion.

## References tab

The **References** tab in the media detail view lists where the asset is used, including drafts and
historical versions. It applies the requesting user's access rights: editors see only documents they can
read, and unreadable documents are not listed. Results identify the collection or global and provide a
link to the corresponding document or version in Payload.

The guard and the tab are separate. The guard checks supported references across the database and blocks
deletion even when the deleter cannot read the referencing document. The tab is a bounded, paginated,
read-only listing for the current user; it does not disclose records hidden by access control. If a
reference scan cannot complete safely, the guard fails closed rather than treating an incomplete scan as
proof that the media is unused.

## Turning the guard off

```ts
sanityStorage({
  // ...
  preventDeleteWhenReferenced: false,
  collections: {
    media: {
      preventDeleteWhenReferenced: true,
    },
  },
})
```

## Limits

The guard does not cover:

- Arbitrary URLs or plain text that happen to contain a media URL or ID.
- Rich-text node types the plugin does not recognize.
- Direct SQL writes that bypass Payload hooks.
- Sanity documents or other Sanity datasets.
- External systems outside this Payload database.

## Concurrency and errors

On PostgreSQL, transaction-scoped locks serialize guarded deletes and supported reference writes. Other
adapters without those locks fail guarded deletes with `503` instead of guessing.

The Payload relationship guard does not itself mutate Sanity. After a successful Payload commit, the
separate asset lifecycle checks Payload rows and versions plus Sanity document references before
deleting an eligible Sanity asset. The plugin retains referenced or uncertain assets. See
[asset lifecycle](./asset-lifecycle.md) and [failure semantics](./FAILURE_SEMANTICS.md) for dataset
ownership, locking, retries, and errors.
