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
| `src/server/` | Routes, assets, the page cache, the owner's logo and background work |
| `src/api.blood`, `auth.blood` | The admin API and signing in |
| `src/contact.blood` | The contact form and mail, through `curl` |
| `src/store.blood` | The documents on disk, drafts and versions |
| `src/legacy.blood` | The import from 1.x |
| `src/library.blood` | The photo folders and `_meta.yaml` |
| `src/moves.blood` | Where photos went, and how documents follow them |
| `src/uses.blood` | Where photos are shown, also where nobody chose them |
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

A name can be given to another photo later, so a name alone does not say which photo is meant. A name with a
`moved` does: it is what the photo was called right after that entry. Documents have one, and so has every
request from the admin area.

The entry is written before the photo is touched. When Phos is stopped in between, the next start finds the
entry and either finishes the move or takes it back. An entry is `planned` until the photo is in its new place.
From then on it has happened, whatever else is found under the old name. It is `moved` while the photo's words
could not be taken from the old folder yet, and then `done`. When a folder is away, a planned entry waits. It
goes to the end of the list once it is settled, because documents may have followed later ones already.

When Phos starts and the list has more than 20,000 entries, it brings all versions up to date and keeps the newest
15,000. A deleted category is one entry. `since` says from where on the list is complete. A document from
before that, for example after `moves.json` was lost, still opens, but Phos says that its photos may be others
now.

A photo that is merely gone, because somebody took its file away or a disk is not there, is not in the list.
Its places and its words wait for it, and no other photo gets its name as long as the site, the draft or an
earlier version shows it.

The list also remembers what 1.x called the folders it knew, and what a site from 1.x shows and nobody has
found yet. So a repeated import finds photos that have moved since the first one, and folders and converted
photos that turn up late get their places.

Documents and photos are written to a new file that then takes the place of the old one (`put_file` in
`src/store.blood`). What takes several files is written down first: moves in `moves.json`, a new order of the
categories in `order.json`. `src/crash_tests.blood` cuts the power before and after every single write, on a
simulated disk, and lets the disk fail or run full at each of them, and checks that nothing is lost.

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
is 428. `If-Match: *` stands for whichever revision there is. It is for a script that has the site to itself,
because it replaces or publishes edits that nobody asking for it has seen. The admin area never sends it.

Everything that names a photo or category can say as of when it means the name, with the `moved` of the library
that the name came from in the header `X-Phos-Moved`. Phos then finds the photo wherever it is now. 404 means that
it was deleted, 410 that the list does not reach back that far. Without the header a name is one of today.

An answer with something from the library has `moved` and `seen: { run, n }`. `run` is another one after each
start and `n` grows with each change, so of two answers the newer one can be told. A change to one photo or
category answers with just that. `stale` in it means that somebody changed other words of that category by hand,
so the window reads the library again.

`POST /api/uses` with `{ photos, category }` answers where photos are shown, live and in the draft, and marks with
`auto` what nobody chose. Its `mark` goes into `POST /api/delete`, which answers 412 when they are shown elsewhere
by then. That one deletes several photos at once, or a category, and says in `trouble` when it had to stop.

`publish` and `versions` answer with a `note` when the published site could not be filed among the earlier
versions. As long as that is so, nothing else can be published, because the site would be lost.

`GET /api/messages?before=<id>&at=<at>` goes on after a message, or where it was when somebody deleted it.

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
- `node --test 'web/**/*.test.mjs'` covers what the admin area and the viewer decide by themselves, the arithmetic
  of the scene editor, and two mistakes in style sheets that no browser reports.
- `tests/smoke.sh` starts a binary or an image and checks it from outside with `curl`: pages, headers,
  photos, the admin API, moving and replacing photos, break-in attempts, a restart.
- `tests/fuzz/fuzz.py` sends broken and hostile requests to a server on scratch data for as long as you like.
- `tests/graphics.mjs` measures [graphics memory](design.md#graphics-memory).
