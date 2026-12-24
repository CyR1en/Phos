# Upgrading from 1.x

Version 2 is a new program. The Astro site, the Node admin server and nginx are gone. Your site, your
photos and their descriptions carry over.

## Steps

1. If you uploaded a logo of your own, save it now, while 1.x is running. It is kept inside the container, and
   step 5 replaces the container:

   ```sh
   mkdir ../phos-logo
   docker compose exec -T phos sh -c 'cd /app/public && tar cf - logo*' | tar xf - -C ../phos-logo
   ```

   Without Docker it is in `public/`.
2. Stop 1.x and copy the config folder and the photos folder, both at the same time. Together with the logo this copy
   is the only [way back](#going-back). It goes next to this checkout, not into it, because 1.x would build it into
   its image:

   ```sh
   docker compose stop
   mkdir ../phos-1.x &&
     git describe --tags > ../phos-1.x/version &&
     sudo cp -a AppData ../phos-1.x/ &&
     sudo ls ../phos-1.x/AppData/config
   ```

   This has to end with a list that has `site.db` in it. If `mkdir` says that the folder exists, nothing was copied, and
   what is there comes from an earlier upgrade. Take another name for the new copy then, also when you go back.

   On Linux the folders belong to the user that the container runs as, hence `sudo`. On a Mac you can leave it out. If
   `.env` sets `PHOTOS_PATH` or `CONFIG_DIR`, copy those folders instead of `AppData`. Without Docker they are `photos`
   and `config`.
3. Check that `.env` sets `ADMIN_PASSWORD`. The compose file no longer falls back to `admin`, and
   without a password there is no admin area. Leave `PUBLIC_SITE_URL` as it is: by that address Phos
   knows the pictures of your own site.

   If a reverse proxy is in front of Phos, add `TRUST_PROXY=1`, and see that the proxy passes on `Host` and
   `X-Forwarded-For`, as [shown here](configuration.md#https). 1.x believed that header from anybody. Phos 2 only
   does so when you say that there is a proxy. Otherwise all visitors count as one, and a stranger who tries out
   passwords keeps you waiting too.
4. Get your photos ready. Convert TIFF, BMP and AVIF photos to JPEG, see [below](#tiff-bmp-and-avif), because Phos 2
   shows JPEG, PNG and WebP. And look into folders that have nearly the same name, see
   [further below](#folders-that-1x-took-for-one). A photo that was saved for print, in CMYK, will look different.
   Phos names such photos in its log, so you can export them again as sRGB now or later.
5. Make sure that all your photo folders are there. Leave `photos-cache.json` in the config folder: from this list
   of 1.9 Phos knows which photos 1.x showed and what it called them. Then update and start:

   ```sh
   git checkout main && git pull
   docker compose up -d --build
   ```

   If `git pull` stops because you have changed `docker-compose.yml`, keep your file beside the copy from step 2 and take
   the new one. Then make your changes in that. The ports, the folders and the variables have the same names there:

   ```sh
   cp docker-compose.yml ../phos-1.x/
   git checkout docker-compose.yml && git pull
   ```

   If the build stops with `CPU ISA level is lower than required`, the processor is too old for the compiler. If it
   stops with `exit code: 137`, there was not enough memory: it takes about 2 GB. In both cases, replace `build: .` in
   `docker-compose.yml` with the `image:` line below it, and enter `docker compose up -d`.
6. Look through the site and the admin area. On its first start Phos imports `site.db` from the
   config folder, or `site-config.json` if there is no database. `docker compose logs phos` says what
   it found, and what it had to leave out or change.
7. Upload your logo again, in Settings. Phos 2 takes one SVG, or one PNG with a transparent background,
   so it needs no second logo for dark pages: where the shape says it all, Phos shows it in the colour of the
   text. If it should keep its own colours, say so beside it. A JPEG has a background of its own: export the
   logo as a PNG without one.

The service name, the port, both folders and the variables `PHOTOS_PATH`, `CONFIG_DIR`,
`ADMIN_PASSWORD`, `PUBLIC_SITE_URL`, `PORT`, `PUID` and `PGID` are the same as before.

### TIFF, BMP and AVIF

1.x also took `.tiff`, `.bmp` and `.avif` files. Phos 2 leaves them where they are, but does not show them.
Before you upgrade, put a JPEG or PNG with the same name and its own ending beside each one, or in its place:
`harbour.jpg` for `harbour.tiff`. The import then takes the new file wherever your site named the old one, if it shows
the same picture. Version 1.9 kept a small picture of every photo, and Phos compares the new file with that as soon as
it has developed it. Until then those places stay empty. A copy that is cropped, or has very different colours, does not
count. The log names it, and you choose it yourself in the admin area.

On a Mac this makes a JPEG beside every such photo in `AppData/photos`, or wherever your photos folder is. It skips
photos that have one already:

```sh
find AppData/photos -type f \( -iname '*.tif' -o -iname '*.tiff' -o -iname '*.bmp' -o -iname '*.avif' \) -exec sh -c '
  for old; do
    new="${old%.*}.jpg" part="${old%/*}/.part.jpg"
    [ -e "$new" ] || { sips -s format jpeg -s formatOptions 95 "$old" --out "$part" && mv "$part" "$new"; }
  done' sh {} +
```

Each new file is called `.part.jpg` until it is done, so that its name is spelled exactly like the old one. Programs on a
Mac store letters such as й or が in another way, and then the import may not see that two names are the same.

On Linux, begin with `sudo find`, install ImageMagick and put this in place of the line with `sips`. Before version 7
its command is called `convert`, not `magick`:

```sh
    [ -e "$new" ] || magick "$old[0]" -auto-orient -quality 95 "$new"
```

Titles and descriptions belong to the name of a file. If a converted photo has some, or is the cover of its
folder, write the new name in that folder's `_meta.yaml` too.

Keep the originals until you are sure that you will not go back. While both files are there, 1.x shows both.

On its first start Phos names the ones in the log that have no converted copy yet. You can still make one later.
As soon as Phos finds it, after a restart or when you choose "Look for new photos", it takes the places of the
old file. The same goes for a folder that was not there during the import.

### Folders that 1.x took for one

1.x had its own name for each folder, in small letters and dashes. `New York`, `new_york` and `new-york` were all
`new-york` to it, and it showed only the last of them. Phos 2 shows every folder that has photos. So if some of yours
differ only in capitals, spaces or signs, look into them before you upgrade, and take out what your visitors should
not see. On its first start Phos names such folders in the log.

Titles, places and old addresses go to the folder that 1.x showed. Phos finds it in the list from step 5. If you have
saved its photos again since, Phos knows them by what they show, once it has developed them. Versions before 1.9 had no
such list in the config folder. After one of those, Phos leaves out what it cannot tell for certain, and says so in the
log.

## What changes

- **Astro plugins no longer work.** For analytics, verification tags and small widgets, use
  [HTML snippets](configuration.md#html-snippets) in `CONFIG_DIR/snippets`. Plugin settings stay in
  `site.db` and are not imported.
- **The immersive gallery is now a scene.** Your layout comes along, and a home page can have several
  scenes. If you never moved a photo out of the standard layout, the photos hang in rows instead, whole and
  side by side. Desktop and phone are looked at separately.
- **A category has a page of its own**, such as `/galleries/wedding/`. The old addresses still work, also
  those of single photos and of the smaller copies that 1.x made of them. They lead to the photo wherever it is
  now, and nowhere once it is deleted. The exception is what 1.x gave the same address twice: the smaller copies
  of two photos in a folder that differ only in their ending, such as `a.jpg` and `a.png`. Those lead nowhere.
- **Your galleries keep their addresses.** Two kinds cannot. Where a name had no letters from A to Z and no
  digits, 1.x gave the gallery an address that begins with a dash, or none at all. And an address can have at
  most 500 characters. Such a gallery gets a new address and keeps its place in Collections. The log names the
  old and the new address, and the old one leads to the new one.
- **Pictures have to be among your photos.** 1.x could show one from another website on the About page and
  for shared links. Phos leaves such a picture out, says so in its log, and you choose one of your photos. An
  address with a host, such as `https://example.com/photos/full/wedding/a.jpg`, is one of your photos only
  when that host is the one in `PUBLIC_SITE_URL`. Without that variable it is `localhost:8080`, as in 1.x.
- **Your biography can have headings, lists and links now.** They are written as Markdown. So the import puts a
  backslash before a sign that would mean something else there, and your text looks as it did.
- **A panel in Collections without words of its own** shows the description of its category or gallery.
- **Themes are now palettes.** They only change paper and ink. The other colours on a page come from
  your photos.
- **Nothing is rebuilt.** Publish takes effect at once.
- **Developed photos are JPEG** instead of WebP and AVIF.
- **Formspree is not used.** The contact form keeps messages in the admin area and can send copies
  through your mail server.
- **These variables do nothing now:** `ADMIN_PORT`, `DB_PATH`, `CONFIG_PATH`, `PHOTOS_CACHE_PATH`,
  `PUBLIC_FORMSPREE_ID`, `PUBLIC_ADMIN_BUILD_LOG`.

## Going back

**Do not start 1.x on folders that Phos 2 has changed, not even to have a look.** 1.x knows a photo only by its
name. Where you moved or replaced one and another photo has its name now, 1.x shows that one, and goes on doing
so when the right photo is back, because it keeps the copies it made.

So let 1.x have the copy from step 2. The folders of version 2 stay where they are, with everything you did there.

1. Stop Phos with `docker compose down`, and name the copy in `.env`. If the file has these two lines already, put a `#`
   before the old ones, because you may want them back:

   ```ini
   PHOTOS_PATH=../phos-1.x/AppData/photos
   CONFIG_DIR=../phos-1.x/AppData/config
   ```

   Without Docker, put the copy in place of both folders, not on top of them.
2. Take away what 1.x made of the photos, and its list of that. Always both: 1.x makes them again.

   ```sh
   sudo rm ../phos-1.x/AppData/config/photos-cache.json
   docker volume rm phos_generated-photos
   ```

   `docker volume ls` shows the full name of the volume. It may be gone already. Without Docker, move
   `public/photos/` and `config/photos-cache.json` away instead.
3. Start the version you had, on a port that your visitors do not use:

   ```sh
   git checkout "$(cat ../phos-1.x/version)"
   PORT=8081 docker compose up -d --build
   ```

   It takes a while to make all the copies. `docker compose logs phos` ends with `Starting nginx...` when it is done.
   Then look at the first screen, every gallery and every category at port 8081, and open some photos large.
4. Only when every photo is the right one, give the site its usual port with `docker compose up -d`. Then upload your
   logo again in the admin area of 1.x and republish.

## Coming forward again

Both versions have their own folders now, and `.env` says which ones are in use. Stop 1.x with `docker compose down`
and decide which site goes on:

- **The one from version 2**, as you left it. Nothing that you did in 1.x since then is in it. Make `.env` as it was
  before you went back, and go on with the commands of [step 5](#steps).
- **The one from 1.x**, with everything you did there since. Make a new copy of it for version 2:

  ```sh
  mkdir ../phos-2 && sudo cp -a ../phos-1.x/AppData ../phos-2/
  ```

  Then name that in `.env`. If `mkdir` says that the folder exists, take another name here and there:

  ```ini
  PHOTOS_PATH=../phos-2/AppData/photos
  CONFIG_DIR=../phos-2/AppData/config
  ```

  Go on from [step 4](#steps), because the photos in the copy are those of 1.x.

## Repeating the import

Stop Phos, move `site.json`, `draft.json`, `settings.json` and `versions/` out of the config folder, and start it
again. Leave `moves.json` and `photos-cache.json` there: they say what 1.x meant by a name, and where that photo went
since. What Phos cannot tell for certain it leaves out, and the log names it.

## Cleaning up

Once you are happy with version 2, remove the volume with the old thumbnails. `docker volume ls` shows
its full name, which ends in `generated-photos`. If you go back after that, 1.x makes them again:

```sh
docker volume rm phos_generated-photos
```

When you are sure that you will not go back, and `.env` does not name `../phos-1.x`, you can delete that folder and
`../phos-logo` too.

A checkout that was built without Docker may still have `node_modules/`, `dist/`, `public/`, `.astro/`
and `src/generated/`. You can delete them. `src/generated/` can hold your mail password.
