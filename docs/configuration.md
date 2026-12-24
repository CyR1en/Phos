# Configuration

Phos reads its configuration from environment variables when it starts. Everything about the site
itself is edited in the admin area.

## With Docker Compose

Set these in `.env`, next to `docker-compose.yml`. [.env.example](../.env.example) is a starting point.

| Variable | What it does | Default |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Turns on the admin area. Without it there is none. | none |
| `PUBLIC_SITE_URL` | The public address, such as `https://example.com`. Used for canonical links, the sitemap and link previews. | none |
| `PORT` | The port on your machine. | `8080` |
| `PHOTOS_PATH` | Your photos folder. | `./AppData/photos` |
| `CONFIG_DIR` | The folder for documents and settings. | `./AppData/config` |
| `PUID`, `PGID` | The user and group that own both folders. | `1001` |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy that sets `X-Forwarded-For`. | off |
| `CSP_EXTRA` | Hosts that your HTML snippets may load from, separated by spaces. | none |
| `WORKERS` | How many photos to develop at once, 1 to 64. | all processors but one, at most 3 |
| `LISTEN_PORT` | The port inside the container. There is rarely a reason to change it. | `8080` |

The password `admin` is refused unless you also set `ADMIN_ALLOW_DEFAULT=1`, which the compose file
does not pass on.

At start the container gives both folders to `PUID:PGID`, drops root and runs as that user. Its root
filesystem is read-only.

## Without Docker

The program reads the same variables, with these differences:

| Variable | What it does | Default |
| --- | --- | --- |
| `HOST` | The IPv4 address to listen on. | `127.0.0.1` |
| `PORT` or `LISTEN_PORT` | The port to listen on. `LISTEN_PORT` wins. | `8080` |
| `PHOTOS_PATH` | The photos folder. | `./photos` |
| `CONFIG_DIR` | The documents folder. | `./config` |
| `CACHE_DIR` | The developed photos. | `cache` in `CONFIG_DIR` |
| `WEB_DIR` | The `web` folder of this repository. | `./web`, or `web` next to the program |
| `PHOS_DEV` | Set to `1` to pick up edits in `web/` without a restart. | off |

A trap in a Blood program ends the process. Run Phos under something that starts it again, such as
systemd with `Restart=on-failure`. The compose file does this with `restart: unless-stopped`.

## The config folder

| File | What it holds |
| --- | --- |
| `site.json` | The published site |
| `draft.json` | Changes that are not published yet |
| `versions/` | The last 50 published sites |
| `settings.json` | Private settings, including the mail password |
| `messages.json` | The inbox. Takes up to 20,000 messages and never deletes one by itself |
| `moves.json` | Where photos went that you moved, renamed or deleted, so that drafts, undo and earlier versions still find them. Do not delete it |
| `order.json` | Only there until every category has its place in a new order, for example while the folder of one is away |
| `library.json` | What is known about each photo. Made again when missing |
| `brand/` | Your logo and icon. Those that you replaced or removed are in `earlier/`, which you can empty |
| `snippets/` | Your HTML snippets |

Every file is replaced in one step, so a power cut leaves the old one or the new one. If you change `site.json` by
hand while Phos is stopped, its next start adds that site to the earlier versions, beside the one you published. A
document that Phos cannot read stays in the folder with `.damaged-` in its name, and Phos goes on with the last good
one.

**Backups.** Copy the config folder and the photos folder, both at the same time, because the documents
name photos by their place. The developed photos are not worth keeping: Phos makes them again.

## Copies by email

A message from the contact page is in the inbox before a copy goes to your mail server. When you stop Phos
while a copy is on its way, it waits up to four seconds for the mail server to confirm it. If the
connection breaks in these seconds, or the power fails before the answer, nobody can tell whether the copy
arrived. Phos sends it again at its next start, so you may get it twice. Both have the same `Message-ID`,
which tells a mail program or a filter that they are one.

If the connection breaks while Phos goes on running, it does not send the copy again. Inbox says that the
copy could not be sent, but it may have arrived.

Stopping can take up to eight seconds. Docker waits ten. If you set `stop_grace_period`, do not go below that.

## HTTPS

Phos speaks plain HTTP. Put a reverse proxy in front of it for HTTPS, and set `TRUST_PROXY=1` so that
the limits on sign-in attempts and messages count each visitor separately. With Caddy:

```
photos.example.com {
	reverse_proxy localhost:8080
}
```

With nginx, allow large uploads and pass the address on:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 100m;
}
```

By `Host` Phos knows its own address when you sign in, and by `X-Forwarded-For` it tells visitors apart.

Set `PUBLIC_SITE_URL` to the `https://` address. Phos then also asks browsers to stay on HTTPS. You can still sign in
at a plain address in your own network, such as `http://192.168.1.5:8080/admin/`, but nothing protects your password on
the way there.

Only set `TRUST_PROXY` when there is a proxy. Otherwise visitors could write their own address.

Phos keeps up to 2048 connections open, and gives slow ones three minutes so that a large photo gets
through a slow line. Someone who holds all of them keeps other visitors out, so let the proxy limit how
many one address may open. With nginx:

```nginx
# next to the server block
limit_conn_zone $binary_remote_addr zone=visitors:10m;

# inside it
limit_conn visitors 30;
```

## HTML snippets

For analytics or a verification tag, put HTML in the config folder:

- `snippets/head.html` goes at the end of `<head>` on every public page.
- `snippets/body.html` goes at the end of `<body>`.

Phos picks up changes within a few seconds. Its content security policy blocks inline scripts and
other hosts, so load scripts from a file and name the host:

```html
<script defer src="https://stats.example.com/script.js"></script>
```

```sh
CSP_EXTRA=https://stats.example.com
```
