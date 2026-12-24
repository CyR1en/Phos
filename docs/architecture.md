# Architecture

Phos is one program written in Blood and a folder of hand-written CSS and JavaScript. There is no
bundler, no framework and no package manager for the web files.

```
photos/    originals, one folder per category      ┐
config/    documents as JSON files                 ├─ phos ── pages, photos, admin API
cache/     developed photos                        │
web/       styles, scripts, fonts, admin           ┘
```

## The server

| Path | What it does |
| --- | --- |
| `src/model.blood` | The documents: `Site`, `Library`, `Settings`. The JSON on disk and in the API is exactly these |
| `src/config.blood` | Environment variables |
| `src/server/` | Routes, assets, the page cache and background work |
| `src/api.blood`, `auth.blood` | The admin API and signing in |
| `src/contact.blood` | The contact form and mail, through `curl` |
| `src/store.blood` | The documents on disk, drafts and versions |
| `src/legacy.blood` | The import from 1.x |
| `src/library.blood` | The photo folders and `_meta.yaml` |
| `src/moves.blood` | Where photos went, and how documents follow them |
| `src/develop.blood` | Decoding, resizing and measuring photos |
| `src/view/` | Pages as pure functions from documents to HTML |
| `src/motion.blood` | Where the photos of a scene are at every moment of the scroll |
| `src/wall.blood` | How the photos of a scene hang when nobody has arranged them |

Pages, styles and scripts are answered from memory on one network thread. A finished page is kept
until something changes. Photos from disk, the admin API and the contact form run on worker threads.
Each photo is developed by a child process, `phos develop`, so a large or damaged photo can neither stop
the site nor leave memory behind.

At start Phos reads everything under `web/`, compresses it and makes one hash over it. The hash is part of
every asset's address, so browsers may keep the files for good. Photos work the same way: the key in
`/p/<key>/<width>.jpg` changes with the photo. Pages are checked with the server on every visit, which
costs a 304 when nothing changed.

## Files and photos that move

A photo's id is its place on disk, `category/file`, and every document names photos by it. So a photo that
moves, gets another name or is deleted changes the site, the draft, every earlier version and every step of
undo in an open window. Phos does not rewrite them all. `config/moves.json` is the one list of what happened,
and each document says in `moved` how far it has followed. It is brought up to date when it is next used.

The entry is written before the photo is touched. When Phos is stopped in between, the next start finds the
entry and either finishes the move or takes it back. Documents and photos are written to a new file that then
takes the place of the old one (`put_file` in `src/store.blood`). `src/crash_tests.blood` cuts the power after
every single write, on a simulated disk, and checks that nothing is lost.

One lock, the desk, is held for the whole of any change to documents or photos. What pages are made from is
behind another one that is only held for a moment, so visitors never wait for the owner.

## Traps

In Blood, a mistake such as an index out of bounds ends the whole process. Code that handles requests or
files avoids the operations that can trap, and Docker starts the container again if one is missed.

## The web files

`web/site/js/main.js` is the only entry on public pages. It loads a feature's script only when the
feature is on the page. Pages are complete without JavaScript.

`web/admin/` is the admin area: plain ES modules with a small signal library in `js/lib/dom.js`. It puts the
real page in a frame with `/?preview=draft`, which only answers with the draft to a signed-in owner.

## The API

All of it is under `/api/`, as JSON, with a session cookie that scripts cannot read and that other sites
cannot send. Requests that change something also need the header `X-Phos: 1` and must come from the same
origin.

Saving, publishing, discarding and going back to a version need `If-Match` with the revision the window has
in front of it. Phos accepts every revision since the last real edit, so a photo that moved meanwhile is no
conflict, but an edit in another window is one: the answer is 409 and nothing changes. Without the header it
is 428.

A change to one photo or category answers with just that, and with `moved`, the newest entry of the list
above. When it is larger than the document's own, the window asks for the site again.

A name that ends in a space, a dot or `|` gets one more `|` in the address, because no part of an address may
end in a space or a dot. `photoPath` in `web/admin/js/lib/api.js` does that.

## The image

The Dockerfile compiles a static binary for amd64 and arm64 and copies it onto Alpine with `web/`, `curl`,
CA certificates and `su-exec`. It comes to about 11 MB. The compiler's version and checksum are pinned at
the top of the [Dockerfile](../Dockerfile), and the workflow reads them from there.

To move to another version of Blood, change the version and both checksums, which are in `SHA256SUMS.txt` of
its [release](https://github.com/anomalyco/blood/releases), then run every test. Blood may change its
language and packages in any release before 1.0.

## Tests

- `blood test` covers the server, next to the code in `*_tests.blood`, including power cuts.
- `node --test 'web/**/*.test.mjs'` covers the arithmetic of the scene editor and two mistakes in style sheets that no browser reports.
- `tests/smoke.sh` starts a binary or an image and checks it from outside with `curl`: pages, headers,
  photos, the admin API, moving and replacing photos, break-in attempts, a restart.
- `tests/fuzz/fuzz.py` sends broken and hostile requests to a server on scratch data for as long as you like.
- `tests/graphics.mjs` measures [graphics memory](design.md#graphics-memory).
