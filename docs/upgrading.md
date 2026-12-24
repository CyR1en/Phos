# Upgrading from 1.x

Version 2 is a new program. The Astro site, the Node admin server and nginx are gone. Your site, your
photos and their descriptions carry over.

## Steps

1. Copy your config folder and photos folder somewhere safe.
2. Check that `.env` sets `ADMIN_PASSWORD`. The compose file no longer falls back to `admin`, and
   without a password there is no admin area. Leave `PUBLIC_SITE_URL` as it is: by that address Phos
   knows the pictures of your own site.
3. Convert TIFF, BMP and AVIF photos to JPEG, see [below](#tiff-bmp-and-avif). Phos 2 shows JPEG, PNG and
   WebP.
4. If you uploaded a logo of your own, save it now. 1.x kept it inside the container, and the next step
   replaces the container:

   ```sh
   mkdir old-logo
   docker compose exec -T phos sh -c 'cd /app/public && tar cf - logo*' | tar xf - -C old-logo
   ```

   Without Docker it is in `public/`.
5. Update and start:

   ```sh
   git pull
   docker compose up -d --build
   ```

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
`harbour.jpg` for `harbour.tiff`. The import then takes the new file wherever your site named the old one.

On a Mac this makes a JPEG beside every such photo in the folder `photos`. It skips photos that have one
already:

```sh
find photos -type f \( -iname '*.tif' -o -iname '*.tiff' -o -iname '*.bmp' -o -iname '*.avif' \) -exec sh -c '
  for old; do
    new="${old%.*}.jpg"
    [ -e "$new" ] || sips -s format jpeg -s formatOptions 95 "$old" --out "$new"
  done' sh {} +
```

Elsewhere, install ImageMagick and put this in place of the line with `sips`. Before version 7 its command is
called `convert`, not `magick`:

```sh
    [ -e "$new" ] || magick "$old[0]" -auto-orient -quality 95 "$new"
```

Titles and descriptions belong to the name of a file. If a converted photo has some, or is the cover of its
folder, write the new name in that folder's `_meta.yaml` too.

Keep the originals until you are sure that you will not go back. While both files are there, 1.x shows both.

On its first start Phos names the ones in the log that have no converted copy yet. You can still make one later.
As soon as Phos finds it, after a restart or when you choose "Look for new photos", it takes the places of the
old file. The same goes for a folder that was not there during the import.

## What changes

- **Astro plugins no longer work.** For analytics, verification tags and small widgets, use
  [HTML snippets](configuration.md#html-snippets) in `CONFIG_DIR/snippets`. Plugin settings stay in
  `site.db` and are not imported.
- **The immersive gallery is now a scene.** Your layout comes along, and a home page can have several
  scenes. If you never moved a photo out of the standard layout, the photos hang in rows instead, whole and
  side by side. Desktop and phone are looked at separately.
- **A category has a page of its own**, such as `/galleries/wedding/`. The old addresses still work, also
  those of single photos and of the smaller copies that 1.x made of them. The exception is what 1.x gave the
  same address twice: the smaller copies of two photos in a folder that differ only in their ending, such as
  `a.jpg` and `a.png`, and two folders such as `New York` and `new-york`.
- **Your galleries keep their addresses.** Two kinds cannot. Where a name had no letters from A to Z and no
  digits, 1.x gave the gallery an address that begins with a dash, or none at all. And an address can have at
  most 500 characters. Such a gallery gets a new address and keeps its place in Collections. The log names the
  old and the new address, and the old one leads to the new one.
- **Pictures have to be among your photos.** 1.x could show one from another website on the About page and
  for shared links. Phos leaves such a picture out, says so in its log, and you choose one of your photos. An
  address with a host, such as `https://example.com/photos/full/wedding/a.jpg`, is one of your photos only
  when that host is the one in `PUBLIC_SITE_URL`. Without that variable it is `localhost:8080`, as in 1.x.
- **Themes are now palettes.** They only change paper and ink. The other colours on a page come from
  your photos.
- **Nothing is rebuilt.** Publish takes effect at once.
- **Developed photos are JPEG** instead of WebP and AVIF.
- **Formspree is not used.** The contact form keeps messages in the admin area and can send copies
  through your mail server.
- **These variables do nothing now:** `ADMIN_PORT`, `DB_PATH`, `CONFIG_PATH`, `PHOTOS_CACHE_PATH`,
  `PUBLIC_FORMSPREE_ID`, `PUBLIC_ADMIN_BUILD_LOG`.

## Going back

Phos 2 never writes to `site.db`, `site-config.json` or `photos-cache.json`. To go back, check out the
1.x version again and start it with the same folders. Changes you made in version 2 stay behind,
except those to the photos themselves. Photos you added, moved or deleted, and the names and descriptions
in `_meta.yaml`, are the same for both versions.

To repeat the import, stop Phos, move `site.json`, `draft.json`, `settings.json` and `versions/` out of
the config folder, and start it again. Leave `moves.json` there: it says where photos went since the first
import, and which folder 1.x meant by a name.

## Cleaning up

Once you are happy with version 2, remove the volume with the old thumbnails. `docker volume ls` shows
its full name, which ends in `generated-photos`:

```sh
docker volume rm phos_generated-photos
```

A checkout that was built without Docker may still have `node_modules/`, `dist/`, `public/`, `.astro/`
and `src/generated/`. You can delete them. `src/generated/` can hold your mail password.
