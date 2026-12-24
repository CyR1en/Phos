# Upgrading from 1.x

Version 2 is a new program. The Astro site, the Node admin server and nginx are gone. Your site, your
photos and their descriptions carry over.

## Steps

1. Copy your config folder and photos folder somewhere safe.
2. Check that `.env` sets `ADMIN_PASSWORD`. The compose file no longer falls back to `admin`, and
   without a password there is no admin area.
3. If you uploaded a logo of your own, save it now. 1.x kept it inside the container, and the next step
   replaces the container:

   ```sh
   mkdir old-logo
   docker compose exec -T phos sh -c 'cd /app/public && tar cf - logo*' | tar xf - -C old-logo
   ```

   Without Docker it is in `public/`.
4. Update and start:

   ```sh
   git pull
   docker compose up -d --build
   ```

5. Look through the site and the admin area. On its first start Phos imports `site.db` from the
   config folder, or `site-config.json` if there is no database. `docker compose logs phos` says what
   it found.
6. Upload your logo again, in Settings. Phos 2 takes one SVG, or one PNG with a transparent background,
   and shows its shape in the colour of the text, so it needs no second logo for dark pages. A JPEG has a
   background of its own: export the logo as a PNG without one.

The service name, the port, both folders and the variables `PHOTOS_PATH`, `CONFIG_DIR`,
`ADMIN_PASSWORD`, `PUBLIC_SITE_URL`, `PORT`, `PUID` and `PGID` are the same as before.

## What changes

- **Astro plugins no longer work.** For analytics, verification tags and small widgets, use
  [HTML snippets](configuration.md#html-snippets) in `CONFIG_DIR/snippets`. Plugin settings stay in
  `site.db` and are not imported.
- **The immersive gallery is now a scene.** Your layout comes along, and a home page can have several
  scenes. If you never moved a photo out of the standard layout, the photos hang in rows instead, whole and
  side by side. Desktop and phone are looked at separately.
- **A category has a page of its own**, such as `/galleries/wedding/`. The old addresses still work, also
  those of single photos. The one exception is two photos in a folder that differ only in their ending,
  such as `a.jpg` and `a.png`: 1.x gave both the same address.
- **Pictures have to be among your photos.** 1.x could show one from another website on the About page and
  for shared links. Phos leaves such a picture out, says so in its log, and you choose one of your photos.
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
import.

## Cleaning up

Once you are happy with version 2, remove the volume with the old thumbnails. `docker volume ls` shows
its full name, which ends in `generated-photos`:

```sh
docker volume rm phos_generated-photos
```

A checkout that was built without Docker may still have `node_modules/`, `dist/`, `public/`, `.astro/`
and `src/generated/`. You can delete them. `src/generated/` can hold your mail password.
