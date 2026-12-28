# Architecture

Phos is one Blood program and a folder of CSS, JavaScript and fonts.
[blood-web](https://github.com/anomalyco/blood-web) renders HTML on the server.
The browser loads the styles and ES modules directly. Building and running Phos requires no Node toolchain.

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
| `src/server/` | HTTP, redirects, assets, the page cache, the owner's logo and background work |
| `src/api.blood`, `auth.blood` | The admin API and signing in |
| `src/repeat.blood` | Answers to requests that come a second time |
| `src/contact.blood` | The contact form and mail, through `curl` |
| `src/store.blood` | The documents on disk, drafts and versions |
| `src/legacy.blood` | The import from 1.x |
| `src/library.blood` | The photo folders and `_meta.yaml` |
| `src/moves.blood` | Where photos went, and how documents follow them |
| `src/uses.blood` | Where photos are shown, also where nobody chose them |
| `src/develop.blood` | Decoding, resizing and measuring photos |
| `src/view/` | Public page routes, blood-web views and the admin sign-in page |
| `src/motion.blood` | Where the photos of a scene are at every moment of the scroll |
| `src/wall.blood` | How the photos of a scene hang when nobody has arranged them |

Pages, styles and scripts are answered from memory on one network thread. A finished page is kept
until something changes. Photos from disk, the admin API and the contact form run on worker threads.
Each photo is developed by a child process, `phos develop`, so a large or damaged photo can neither stop
the site nor leave memory behind.

At start Phos reads everything under `web/`, compresses it and makes one hash over it. The hash is part of
every asset's address, so browsers may keep the files for good. Photos work the same way: the key in
`/p/<key>/<width>.jpg` changes with the photo. Pages are checked with the server on every visit, which
costs a 304 when nothing changed. The library has the length and a checksum of every developed file. One that is
damaged is never sent, and is made again.

A key is only answered while a photo in the library has it, so what was deleted or replaced is off the web at once. Its
files go within a second or so, as soon as nothing is being developed, because that may be the same picture. `library.json`
says which ones still have to go. Phos only removes what it has developed itself. What it made of a photo that somebody
took away without it stays, and its key is in `moves.json`: when a disk comes back, nothing has to be developed again.

## Files and photos that move

A photo's id is its place on disk, `category/file`, and every document names photos by it. So a photo that
moves, gets another name or is deleted changes the site, the draft, every earlier version and every step of
undo in an open window. Phos does not rewrite them all. `config/moves.json` is the one list of what happened,
and each document says in `moved` how far it has followed. It is brought up to date when it is next used.

A name can be given to another photo later, so a name alone does not say which photo is meant. A name with a
`moved` does: it is what the photo was called right after that entry. Documents have one, and so has every
request from the admin area.

Nor does a name say which picture it is, because anybody can put another file there without Phos. So each photo
also has a `print`, which is made from what is in its file. Until somebody has read the file it is made from its
length and its time, and starts with `~`. Requests say which picture they mean, and what a crash interrupted is
sorted out by pictures alone.

A photo that moves gets its new name first and loses the old one last:

1. The entry in the list is `planned`. The photo gets its new name beside the old one, and a copy of its words.
2. The entry is `decided`. From here on it has happened. The old name goes, and the words in the old folder.
3. The entry is `done`.

Both names are of one file, where the disk can do that. If the old one cannot go away, the photo gets a file of its own
under the new name. Otherwise somebody who changes what is in the old place would change the photo too.

After a crash the next start takes back what was only planned and finishes what was decided. Somebody may have
changed the files since, so it looks which picture is where. When the photo is in one of the two places only, that
is where it stays, also when the other one cannot be looked at. No file goes away that is not somewhere else as well,
and one that Phos does not know is left alone. Only a category that is neither in the photos nor in the trash waits.
Its entry goes to the end of the list once it is settled, because documents may have followed later ones already.

So a photo is always in one place. What Phos could not take away in the other one, because its folder is away or may
not be changed, is in `strays`. Nobody sees such a file, nothing else gets its name, and Phos removes it as soon as it
can: it tries when it starts and when somebody looks for new photos. If it is the last one of that picture by then, it
goes to the trash.

When the list or a document that followed it cannot be written, for example because the disk is full, Phos shows the
site all the same and tries again every few seconds. Until it has worked, nothing else is changed.

When Phos starts and the list has more than 20,000 entries, it brings all versions up to date and keeps the newest
15,000. A deleted category is one entry. `since` says from where on the list is complete. A document from
before that, for example after `moves.json` was lost, still opens, but Phos says that its photos may be others
now.

A photo or a folder that is merely gone, because somebody took it away or a disk is not there, has no entry. Its name
and its `print` are in `gone`, and its places and its words wait for it. Nothing new gets a name that is in `gone`, or
that the site, the draft, an earlier version, the words in a folder or an unfinished move still means. Only the
same picture gets its name back, whatever its file is called now. One that nobody had read before it went has no
`print` that says so, and its name stays taken. When an earlier version, a `_meta.yaml` or a
`_meta.damaged-1.yaml` cannot be read, nobody knows which names those are, and nothing is added or moved until it can
be.

Uploads wait in `.phos/` in the photos folder until they are complete. That is the only place where Phos clears away
files that it finds. Other hidden files belong to somebody else, whatever they are called.

The list also remembers what 1.x called the folders it knew and which photos were in them, and what a site from
1.x shows and nobody has found yet. So a repeated import finds photos that have moved since the first one, and
folders and converted photos that turn up late get their places. A name of 1.x is written down once and never means
anything else after that. One that could mean two things means none.

What 1.x meant by a name is in its own `photos-cache.json`: the photos of each folder, how long and how old their files
were, and a picture of each, 20 pixels wide. So the import can tell which of two folders with nearly the same name 1.x
showed, that a folder is away, and whether `harbour.jpg` was saved from `harbour.tiff` or is another photo. Without that
file it goes by the names.

A folder is the one that 1.x showed when it has photos of that list, and a JPEG beside a TIFF is a copy of it when it
shows the same. A file that is as long as the one in the list is the same photo. Any other one has to look like the
small picture, which `unlike` in `src/legacy.blood` measures, and that can only be said once Phos has developed it.
Until then it is `open` in the list of what 1.x showed, its places stay empty, and Phos looks again every five seconds
while it develops. If the folder that is open is called just as 1.x called it, its photos have a `?` in front of their
names meanwhile, because they would show by their own.

Once the folder is known, its photos go by their names, as in 1.x. So a file that somebody exchanged after 1.x had
read the folder for the last time takes the places of the one before. 1.x would have done the same after its next
start. The log names such files.

Documents and photos are written to a new file that then takes the place of the old one (`put_file` in
`src/store.blood`). What takes several files is written down first: moves in `moves.json`, and in `order.json` the
places of categories that their folders do not have yet. When such a folder is away, its place waits there, and the
others are numbered around it. `src/crash_tests.blood` cuts the power before and after every single write, on a
simulated disk, and lets the disk fail or run full at each of them, and checks that nothing is lost.
`src/owner_tests.blood` lives through random days with Phos, in which folders go away and come back, files are
exchanged and the power fails, and compares what Phos shows with what the owner did.

One lock, the desk, is held for the whole of any change to documents or photos. What pages are made from is
behind another one that is only held for a moment, so visitors never wait for the owner.

## Traps

In Blood, a mistake such as an index out of bounds ends the whole process. Code that handles requests or
files avoids the operations that can trap, and Docker starts the container again if one is missed.

## Pages and browser code

Blood's `http` package handles connections, cookies, uploads and responses. After redirects,
the `web.Router` in `src/view/routes.blood` matches public pages, including `/galleries/:slug/`.
The page cache, draft previews and `phos render` use the same routes. Query strings and the
contact form use `web.form_parse`.

Page components build a `web.View<web.NoMsg>` that renders to static HTML. The shared layout in
`src/view/page.blood` sets the theme and preview attributes on the root elements and loads
`early.js` before the stylesheet. Ordinary text and attributes are escaped by the view.
The only places that accept preformatted HTML are rendered Markdown, script-escaped structured data
and the owner's HTML snippets. Previews omit the snippets.

`src/view/admin.blood` renders the editor's shell and sign-in template from the published identity.
The editor shows the actual draft in a frame at `/?preview=draft`, available to the signed-in owner.
The scene editor and `phos scene` render the same fragment as the home page.

Public pages work without JavaScript. `web/site/js/main.js` loads the viewer, scroll effects and other
features as needed. The admin uses ES modules and the signals in `web/admin/js/lib/dom.js`.
Neither needs the blood-web browser runtime or WebAssembly.

## The API

All of it is under `/api/`, as JSON, with a session cookie that scripts cannot read and that other sites
cannot send. Requests that change something also need the header `X-Phos: 1` and must come from the same
origin. The browser says so in `Sec-Fetch-Site`. Where it does not, `Origin` has to be `PUBLIC_SITE_URL` or the `Host`
of the request. The cookie is `Secure` unless the page that signs in came over plain http.

Saving, publishing, discarding and going back to a version need `If-Match` with the revision the window has
in front of it. Phos accepts every revision since the last real edit, so a photo that moved meanwhile is no
conflict, but an edit in another window is one: the answer is 409 and nothing changes. Without the header it
is 428. `If-Match: *` stands for whichever revision there is. It is for a script that has the site to itself,
because it replaces or publishes edits that nobody asking for it has seen. The admin area never sends it. `by` in
`GET /api/state` is the `X-Phos-Request` of the last edit, so a window that never got its answer can tell its own edit
from one of another window. It is empty after a restart.

Everything that names a photo or category can say as of when it means the name, with the `moved` of the library
that the name came from in the header `X-Phos-Moved`. Phos then finds the photo wherever it is now. 404 means that
it was deleted, 410 that the list does not reach back that far. Without the header a name is one of today.

`X-Phos-Print` has the `print` of the photo that the window showed. When another file is in its place by now, the
answer is 412 and nothing changes. A list of `photos` has `prints` beside it. Without either, whatever has the name
is meant.

`PUT /api/draft` can have `chosen` beside the site: the photos that somebody chose since the window was opened, by
their ids, and the `print` of each. A new place whose photo is gone or another picture by now stays empty, and the
answer names the photo in `left_out`. Each quote and each photo of a scene is a place of its own.

Photos and categories have no revision, so a change to one of them says what its sender had in front of them when they
began: `over` has the old value of every part that is to change. If the library has something else there by now, and not
what is wished for either, that part stays as it is and the answer names it in `left_out`. For the order of the
categories `over` has the order before, and when somebody has changed that since, the answer is 409. The same goes for
the mail server, all of it together, so that a password never goes to another server than the one it was typed for.
Without `over`, whatever comes last counts.

An answer can get lost, so a request can be sent twice, by the browser or by the admin area. It does its work once.
Each request that changes something has an id of its own in `X-Phos-Request`, and the same id for the same address
gets the same answer again. While the first one is still at work, the second one waits. Phos remembers the last 100
answers for ten minutes, 16 MB of them at most, and only in memory. A request that was refused has changed nothing, so
that is not remembered, and the same one can be tried again.

A window can ask much later than that, when a laptop has slept, and after a restart Phos knows none of the answers. By then
somebody may have put something else there, and that must not be taken back. The revision takes care of the draft. For what
windows say again by themselves, `library.json` has a note of the last 1,000 requests: new photos and categories, other
files for photos, words, and the order of the categories. One of these changes nothing the second time, even when the
photo has moved. The answer has what is there now, and `left_out` names the parts that somebody has changed since. For the
order that is a 409, and a photo or a category that somebody has deleted since stays deleted: 404.

The notes are written a few seconds after the work at the latest. If Phos is killed just then, an upload with `X-Phos-Again: 1`
still answers with the photo that arrived the first time, if the same picture is there, whatever it is called by now.
Replacing a photo with the file that is there already changes nothing either.

Quotes, footer links and the photos of a scene have an `id`, like scenes and galleries, so that a window can say which
one it means after another window has changed the list. What comes without one gets it when the document is tidied,
made from what it says, so the same quote has the same id in the draft, the live site and an earlier version.

An answer with something from the library has `moved` and `seen: { run, n }`. `run` is another one after each
start and `n` grows with each change, so of two answers the newer one can be told. A change to one photo or
category answers with just that. `stale` in it means that somebody changed other words of that category by hand,
so the window reads the library again.

`POST /api/uses` with `{ photos, category }` answers where photos are shown, live and in the draft, and marks with
`auto` what nobody chose. `count` says how many photos that is, for a category all that are in it now. Its `mark`
goes into `POST /api/delete`, which answers 412 when they are shown elsewhere by then, or when other photos or files
are there. That one deletes several photos at once, or a category, and says in `trouble` when it had to stop.

`publish` and `versions` answer with a `note` when the published site could not be filed among the earlier
versions. As long as that is so, nothing else can be published, because the site would be lost. `versions` also says
in `live` which one visitors see.

`GET /api/messages?before=<id>&at=<at>` goes on after a message, or where it was when somebody deleted it.

A name that ends in a space, a dot or `|` gets one more `|` in the address, because no part of an address may
end in a space or a dot. `photoPath` in `web/admin/js/lib/api.js` does that.

## The image

The Dockerfile compiles a static binary for amd64 and arm64 and copies it onto Alpine with `web/`, `curl`,
CA certificates and `su-exec`. Each target has its own compiler cache. The workflow reads the compiler
version and checksums from the [Dockerfile](../Dockerfile).

The `toolchain` in `package.blood` pins Blood. The `web` dependency pins the Git revision of
`pkg/web` from blood-web. When upgrading Blood, update the toolchain, the Dockerfile version and
both checksums from the [release](https://github.com/anomalyco/blood/releases). Check that the
framework revision works with that compiler. Refresh `package.lock` and run the tests. Both CI and
Docker check that `blood pkg fetch` leaves the lock file unchanged.

## Tests

- `blood test` covers the server, next to the code in `*_tests.blood`, including power cuts.
- `node --test 'web/**/*.test.mjs'` covers what the admin area and the viewer decide by themselves, the arithmetic
  of the scene editor, and two mistakes in style sheets that no browser reports.
- `tests/smoke.sh` starts a binary or an image and checks it from outside with `curl`: pages, headers,
  photos, the admin API, moving and replacing photos, break-in attempts, a restart.
- `tests/fuzz/fuzz.py` sends broken and hostile requests to a server on scratch data for as long as you like.
- `tests/graphics.mjs` measures [graphics memory](design.md#graphics-memory).
