# MyGita media

This repository is the portable content root used locally and at `https://media.gitajyoti.org/`.

Its stable top-level contract uses singular media names:

- `book/` contains canonical structured content, localized metadata, reusable resource catalogs and experience associations.
- `audio/`, `image/` and `video/` contain binary media. Binary media is loaded on demand.
- `media.ver` cheaply identifies the active root catalog.
- `catalog.json` declares books and split-ready mount inventory parts. Its mount `prefixes` remain authoritative transitional runtime routing metadata until the Tranche 2 inventory cutover; they do not define Content-Kit ownership.
- `files.json` explicitly records every physical path's hash, size, MIME type and Content-Kit contract.

MyGita owns the application, product identity, renderer configuration, interface translations and Content-Kit implementation. This repository owns mutable scripture content. Logical paths remain the readable identity used by books, collections and experiences.

To give verses their own pictures in an experience, save each picture under the name in its brief (`docs/<experience>-<slot>-briefs/`, for example `docs/gita-sara-illustration-briefs/`) and run `pnpm list:illustrations`. It adds the picture and its descriptions to the tables that experience reads, skips verses that already show a picture or deck, and writes nothing if a brief or picture is wrong. It works for every experience whose `experience.json` lists picture collections. The rules live in `scripts/illustrations.cjs`, shared with media-admin, where **+ Add picture** does the same for one verse.

Run `pnpm build:inventory` after physical files or book manifests change, then run `pnpm test`. The inventory rules live in `scripts/inventory.cjs`, shared with media-admin, which rebuilds the inventory in the browser when it writes contributor edits. A content deployment must publish files and secondary mounts before the primary `catalog.json`, with `media.ver` last. Full writable multi-mount publication arrives in Content-Kit 3 Tranche 2.

`minimum_kit_version` in `catalog.json` is the oldest Content-Kit an installed app may have; older apps are told to update. A build never changes it. Raise it by hand, only after an app with that Kit is live, then rebuild the inventory.
