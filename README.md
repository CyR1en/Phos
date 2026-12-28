# Phos

Phos (φῶς, Greek for light) is a photography portfolio you host yourself. It is one small server
program and a folder of web files. Put photos in folders, open the admin area, arrange your site on
the site itself, and publish.

![The first screen of a Phos site: one photo that fills the window](docs/images/home.jpg)

![The same photo after scrolling: one print among others on a wall](docs/images/wall.jpg)

- A home page you put together from sections, including scroll scenes: photos you place yourself,
  which visitors fly past as they scroll.
- An admin area that shows the real page while you edit it. Visitors see nothing until you publish.
- Photos are resized, colour matched and given a blurred placeholder on your own machine.
- A contact form with an inbox, and copies by email if you want them.
- No trackers, no external fonts or scripts, no database server, no build step after a change.

## Before you start

Phos is written in [Blood](https://blood-lang.org/) and renders its pages on the server with
[blood-web](https://github.com/anomalyco/blood-web). Both are experimental. The project pins
the compiler and the exact revision of blood-web so a rebuild uses the same versions.

## Quick start

You need Docker with Compose, on an x86-64 or arm64 machine. The compiler asks for an Intel Haswell (2013), AMD Zen
(2017) or Raspberry Pi 5 processor, or a newer one, and for 2 GB of free memory. On an older or smaller machine, use
the published image.

```sh
git clone https://github.com/CyR1en/Phos.git && cd Phos
cp .env.example .env      # set ADMIN_PASSWORD, and PUID and PGID to your `id -u` and `id -g`
mkdir -p AppData/photos AppData/config
docker compose up -d
```

The site is at <http://localhost:8080> and the admin area at <http://localhost:8080/admin/>. The
first build downloads a compiler and takes a few minutes. To skip it, use the published image: in
`docker-compose.yml`, replace `build: .` with the `image:` line below it. It runs on any x86-64 or arm64
processor.

Before you put the site on the internet, place it behind a reverse proxy such as Caddy or nginx.
Phos speaks plain HTTP only. See [HTTPS](docs/configuration.md#https).

## First steps

1. Sign in at `/admin/` with your `ADMIN_PASSWORD`.
2. In Photos, make a category and add photos to it. A category is a folder in your photos folder, so
   you can also copy files there and choose "Look for new photos" in Settings.
3. In Home, write the heading, choose the photos of the first screen and order the sections.
4. In Settings, set the name of the site, and your mail server if you want copies of messages.
5. Publish.

The [admin guide](docs/admin.md) covers the rest.

## Updating

```sh
git pull
docker compose up -d --build
```

Coming from 1.x, read [Upgrading from 1.x](docs/upgrading.md) first. Your site and photos carry over.
Astro plugins do not.

## Development

Install Git, Blood 0.0.23 and Clang 16 or newer. The [Blood installer](https://blood-lang.org/install.sh)
takes `--version 0.0.23`. The first build needs network access to fetch the packages in `package.lock`.

```sh
blood pkg fetch                                 # fetch the pinned dependencies, including blood-web
blood build -o build/phos                       # compile
PHOS_DEV=1 ADMIN_PASSWORD=phos build/phos       # run on ./photos and ./config, picking up edits in web/
blood test                                      # test the server
node --test 'web/**/*.test.mjs'                 # test the browser scripts and styles
tests/smoke.sh build/phos                       # test the whole thing from outside, or an image
```

Some server tests let a disk fail at every single step. If they time out on your machine, give them more than the usual
30 seconds: `BLOOD_TEST_TIMEOUT_MS=180000 blood test`.

[Architecture](docs/architecture.md) says where things are.

## Limits

- Developed photos are JPEG. Blood has no AVIF or lossy WebP encoder yet, so files are larger than
  they could be.
- Phos reads JPEG, PNG and WebP. Export raw and HEIC files first.
- An upload can be 100 MB at most.
- There is one owner and one password. Restarting the server signs you out.
- Mail goes out through `curl`, which the image includes. Outside Docker it has to be installed.

## Documentation

- [Configuration](docs/configuration.md): variables, folders, HTTPS, HTML snippets, backups
- [Admin guide](docs/admin.md)
- [Photos](docs/photos.md): folders, `_meta.yaml`, how photos are developed
- [Design](docs/design.md): light, glass, motion, and how pages adapt
- [Architecture](docs/architecture.md)
- [Upgrading from 1.x](docs/upgrading.md)

Phos is under the [MIT license](LICENSE). The fonts have [their own](web/fonts/LICENSE.txt). You can
support the project on [Ko-fi](https://ko-fi.com/cyr1en).
