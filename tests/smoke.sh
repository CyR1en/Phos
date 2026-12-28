#!/bin/sh
# Starts Phos with an empty config and two photos, then checks it from the outside with curl.
#
#   tests/smoke.sh build/phos      a binary; `web/` is taken from this checkout
#   tests/smoke.sh phos:dev        an image, run the way docker-compose.yml does
#
# DOCKER names another container command. KEEP=1 leaves the temporary folder in place.
set -u

target=${1:?usage: tests/smoke.sh BINARY|IMAGE}
here=$(cd "$(dirname "$0")" && pwd)
docker=${DOCKER:-docker}
password="smoke $$ test"
tmp=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/phos-smoke.XXXXXX")" && pwd -P)
# Deep enough that a file which climbs out of the photos still lands in $tmp.
data=$tmp/one/two
box=
pid=
passed=0
failed=0
status=

cleanup() {
  [ -z "$pid" ] || kill -9 "$pid" 2>/dev/null
  [ -z "$box" ] || "$docker" rm -f -v "$box" >/dev/null 2>&1
  if [ "${KEEP:-}" = 1 ]; then echo "kept $tmp"; else rm -rf "$tmp"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# --- Checks -----------------------------------------------------------------

ok() { passed=$((passed + 1)); echo "  ok    $1"; }
no() { failed=$((failed + 1)); echo "  FAIL  $1${2:+: $2}"; }
is() { if [ "$2" = "$3" ]; then ok "$1"; else no "$1" "expected $3, got ${2:-nothing}"; fi; }

# ask CURL-ARGS...: one request. Leaves $status, $tmp/head and $tmp/body.
ask() {
  : > "$tmp/head"; : > "$tmp/body"
  status=$(curl -sS --max-time 30 --path-as-is -o "$tmp/body" -D "$tmp/head" -w '%{http_code}' "$@" 2>"$tmp/curl") ||
    status="no answer ($(head -n 1 "$tmp/curl"))"
}
# gets WHAT STATUS CURL-ARGS...
gets() { what=$1 want=$2; shift 2; ask "$@"; is "$what" "$status" "$want"; }
head_has() { if tr -d '\r' < "$tmp/head" | grep -Eiq "$2"; then ok "$1"; else no "$1" "no header like $2"; fi; }
body_has() { if grep -Fq "$2" "$tmp/body"; then ok "$1"; else no "$1" "\"$2\" is missing"; fi; }
body_lacks() { if grep -Fq "$2" "$tmp/body"; then no "$1" "\"$2\" is there"; else ok "$1"; fi; }
header() { tr -d '\r' < "$tmp/head" | sed -n "s/^$1: *//Ip" | head -n 1; }
# The admin API, signed in.
api() { method=$1 path=$2; shift 2; ask -b "$tmp/jar" -X "$method" -H 'X-Phos: 1' "$@" "$url/api/$path"; }
# field NAME: the first value of that name in the JSON body.
field() { sed -n "s/.*\"$1\": *\"\{0,1\}\([^\",}]*\).*/\1/p" "$tmp/body" | head -n 1; }
first_field() { grep -o "\"$1\": *\"\{0,1\}[^\",}]*" "$tmp/body" | head -n 1 | sed 's/^"[^"]*": *"\{0,1\}//'; }
# The width written inside a JPEG.
jpeg_width() {
  od -An -v -tu1 "$1" | awk '{ for (i = 1; i <= NF; i++) b[n++] = $i } n > 400000 { exit }
    END { i = 2
      while (i < n && b[i] == 255) {
        m = b[i + 1]
        if (m >= 192 && m <= 207 && m != 196 && m != 200 && m != 204) { print b[i + 7] * 256 + b[i + 8]; exit }
        i += 2 + b[i + 2] * 256 + b[i + 3]
      } }'
}
photo_urls() { grep -oE '/p/[A-Za-z0-9]+/[0-9]+\.jpg' "$tmp/body" | sort -u; }
# key_of ID: what that photo was developed as, from a library in the body.
key_of() { grep -oE '"id":"[^"]*"|"key":"[^"]*"' "$tmp/body" | grep -F -A 1 "\"id\":\"$1\"" | tail -n 1 | cut -d'"' -f4; }
# removed PATH: whether it goes within five seconds.
removed() { tries=0; while [ -e "$1" ]; do tries=$((tries + 1)); [ $tries -lt 25 ] || return 1; sleep 0.2; done; }

# --- Starting and stopping ---------------------------------------------------

free_port() {
  port=$((20000 + $$ % 20000))
  while curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$port/"; [ $? -ne 7 ]; do port=$((port + 1)); done
}

start() {
  if [ -n "$box" ]; then
    "$docker" start "$box" >/dev/null || exit 1
  elif [ -x "$target" ] && [ -f "$target" ]; then
    env -u PORT HOST=127.0.0.1 LISTEN_PORT="$port" PHOTOS_PATH="$data/photos" CONFIG_DIR="$data/config" \
      CACHE_DIR="$data/cache" WEB_DIR="$here/../web" PUBLIC_SITE_URL="$url" ADMIN_PASSWORD="$password" \
      "$target" >> "$tmp/log" 2>&1 &
    pid=$!
  else
    box=phos-smoke-$$
    "$docker" run -d --name "$box" --read-only --tmpfs /tmp --security-opt no-new-privileges \
      --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add SETGID --cap-add SETUID \
      -p "127.0.0.1:$port:8080" -v "$data/photos:/photos" -v "$data/config:/config" -v "$data/cache:/cache" \
      -e PUID="$(id -u)" -e PGID="$(id -g)" -e PUBLIC_SITE_URL="$url" -e ADMIN_PASSWORD="$password" \
      "$target" >/dev/null || { box=; echo "cannot start $target"; exit 1; }
  fi
  tries=0
  until ask "$url/healthz"; [ "$status" = 200 ]; do
    tries=$((tries + 1))
    if [ $tries -ge 150 ]; then echo "$target did not answer within 30 seconds:"; log | tail -n 20; exit 1; fi
    sleep 0.2
  done
}

log() { if [ -n "$box" ]; then "$docker" logs "$box" 2>&1; else cat "$tmp/log"; fi; }

# Asks politely, waits, and leaves the exit code in $code.
stop() {
  if [ -n "$box" ]; then
    "$docker" stop -t 10 "$box" >/dev/null
    code=$("$docker" inspect -f '{{.State.ExitCode}}' "$box")
  else
    kill -TERM "$pid"
    ( sleep 10; kill -9 "$pid" ) >/dev/null 2>&1 &
    guard=$!
    wait "$pid"; code=$?
    kill "$guard" 2>/dev/null
    pid=
  fi
}

# developed LEAST: waits until every photo is developed. Fewer than LEAST to do means that Phos has not looked yet.
developed() {
  tries=0
  while :; do
    api GET library
    done_=$(first_field "done") total=$(first_field total)
    [ "$status" = 200 ] && [ -n "$total" ] && [ "$total" -ge "$1" ] && [ "$done_" = "$total" ] && return 0
    tries=$((tries + 1))
    [ $tries -lt 120 ] || return 1
    sleep 0.5
  done
}

sign_in() {
  printf '{"password":"%s"}' "$password" > "$tmp/login"
  gets "$1" 200 -c "$tmp/jar" -X POST -H 'X-Phos: 1' -H 'Content-Type: application/json' -d "@$tmp/login" "$url/api/login"
}

mkdir -p "$data/photos/coast" "$data/photos/studio" "$data/config" "$data/cache"
cp "$here/smoke/wide.jpg" "$data/photos/coast/wide.jpg"
cp "$here/smoke/turned.jpg" "$data/photos/studio/turned.jpg"
free_port
url=http://127.0.0.1:$port

echo "$target on $url"
start

# --- Visitors ----------------------------------------------------------------

echo "Pages"
for path in / /galleries/ /photos/all/ '/photos/all/?cat=studio' /about/ /contact/ /robots.txt /sitemap.xml /favicon.svg /logo.svg; do
  gets "GET $path" 200 "$url$path"
done
gets "GET /admin/" 200 "$url/admin/"
body_has "the editor can mount" '<div id="app"></div>'
body_has "the sign-in template is there" '<template id="sign">'
body_has "search engines skip the admin" 'name="robots" content="noindex"'
admin_js=$(grep -oE '/assets/[^"]+/admin/js/app\.js' "$tmp/body" | head -n 1)
gets "the editor's module" 200 "$url$admin_js"
head_has "it loads as JavaScript" '^content-type: text/javascript'
gets "HEAD /" 200 -I "$url/"
gets "there is no logo of the owner's yet" 204 "$url/logo.svg?own=1"
gets "an unknown page" 404 "$url/no/such/page/"
body_has "the 404 page is a page" "</html>"
gets "/about redirects" 308 "$url/about"
is "to /about/" "$(header location)" "/about/"
gets "/admin redirects" 308 "$url/admin"
is "to /admin/" "$(header location)" "/admin/"
gets "a redirect cannot leave the site" 404 "$url//example.com/about"

echo "Headers"
ask "$url/"
head_has "Content-Security-Policy" '^content-security-policy:.*default-src'
head_has "nosniff" '^x-content-type-options: nosniff'
head_has "Referrer-Policy" '^referrer-policy:'
head_has "pages are revalidated" '^cache-control: no-cache'
css=$(grep -oE '/assets/[^"]*\.css' "$tmp/body" | head -n 1)
js=$(grep -oE '/assets/[^"]*\.js' "$tmp/body" | head -n 1)
gets "the stylesheet" 200 -H 'Accept-Encoding: gzip' "$url$css"
head_has "it is compressed" '^content-encoding: gzip'
head_has "it is kept for good" '^cache-control:.*immutable'
gets "the script" 200 "$url$js"
head_has "it has the right type" '^content-type: text/javascript'
gets "a page, compressed" 200 -H 'Accept-Encoding: gzip' "$url/"
head_has "it says so" '^content-encoding: gzip'
head_has "caches are told" '^vary:.*accept-encoding'

# --- Signing in ----------------------------------------------------------------

echo "Signing in"
gets "the admin API needs it" 401 "$url/api/state"
gets "uploads need it" 401 -X PUT -H 'X-Phos: 1' -T "$here/smoke/upload.jpg" "$url/api/photos/coast/stranger.jpg"
gets "a wrong password is refused" 401 -X POST -H 'X-Phos: 1' -d '{"password":"nope"}' "$url/api/login"
sign_in "the right one is not"
head_has "the cookie is private" '^set-cookie: phos_session=.*httponly'
head_has "and stays on this site" '^set-cookie:.*samesite=strict'
# The browser vouches for its own pages, whatever Host a proxy passes on. Nobody else can.
gets "a proxy may pass on another host" 200 -X POST -H 'X-Phos: 1' -H 'Host: inside:8080' -H 'Origin: https://photos.example' -H 'Sec-Fetch-Site: same-origin' -d "@$tmp/login" "$url/api/login"
head_has "and over https the cookie stays there" '^set-cookie:.*secure'
gets "another website may not" 403 -X POST -H 'X-Phos: 1' -H 'Host: inside:8080' -H 'Origin: https://photos.example' -d "@$tmp/login" "$url/api/login"
api GET state
is "the state" "$status" 200
ask -b "$tmp/jar" -X POST "$url/api/publish"
case $status in 4*) ok "changes need the X-Phos header" ;; *) no "changes need the X-Phos header" "got $status" ;; esac

# --- Photos --------------------------------------------------------------------

echo "Photos"
if developed 2; then ok "both are developed"; else no "both are developed" "$done_ of $total after a minute"; fi
body_lacks "without a problem" '"problem":"T'
# Not before now, because a page changes with every photo that is ready.
ask "$url/"
gets "an unchanged page is a 304" 304 -H "If-None-Match: $(header etag)" "$url/"
api GET library
grep -oE '"id":"[^"]*"|"key":"[^"]*"|"widths":\[[^]]*\]' "$tmp/body" > "$tmp/list"
count=0 wrong=
while read -r line; do
  case $line in
    '"key"'*) key=$(echo "$line" | cut -d'"' -f4) ;;
    '"widths"'*)
      for width in $(echo "$line" | tr -dc '0-9,' | tr ',' ' '); do
        ask "$url/p/$key/$width.jpg"
        got=$(jpeg_width "$tmp/body")
        [ "$status" = 200 ] && [ "$got" = "$width" ] || wrong="$wrong $key/$width ($status, $got px)"
        count=$((count + 1))
      done ;;
  esac
done < "$tmp/list"
if [ -z "$wrong" ] && [ $count -ge 6 ]; then ok "all $count sizes are there and as wide as they say"; else no "every size" "$count checked, wrong:$wrong"; fi
if grep -q '"widths":\[.*1200\]' "$tmp/list"; then ok "the camera's rotation is applied"; else no "the camera's rotation is applied" "no 1200 px wide photo"; fi
head_has "photos are kept for good" '^cache-control:.*immutable'
head_has "but a proxy asks again" '^cache-control:.*s-maxage=86400'
gets "an unchanged photo is a 304" 304 -H "If-None-Match: $(header etag)" "$url/p/$key/$width.jpg"
gets "a size that does not exist" 404 "$url/p/$key/7.jpg"
ask "$url/photos/all/"
if [ "$(photo_urls | wc -l)" -ge 6 ]; then ok "the page offers them"; else no "the page offers them" "$(photo_urls | wc -l) addresses"; fi

gets "upload" 201 -b "$tmp/jar" -X PUT -H 'X-Phos: 1' -H 'Content-Type: image/jpeg' -T "$here/smoke/upload.jpg" "$url/api/photos/coast/new.jpg"
if cmp -s "$here/smoke/upload.jpg" "$data/photos/coast/new.jpg"; then ok "the original is stored untouched"; else no "the original is stored untouched"; fi
if developed 1; then ok "the upload is developed"; else no "the upload is developed" "$done_ of $total after a minute"; fi
ask "$url/photos/all/"
body_has "and on the site" "coast/new.jpg"
api GET library
sent=$(key_of coast/new.jpg)
gets "its developed files are out there" 200 "$url/p/$sent/480.jpg"
gets "sent again because the answer got lost" 200 -b "$tmp/jar" -X PUT -H 'X-Phos: 1' -H 'X-Phos-Again: 1' -T "$here/smoke/upload.jpg" "$url/api/photos/coast/new.jpg"
if [ "$(find "$data/photos/coast" -name 'new*' | wc -l)" -eq 1 ]; then ok "it is stored once"; else no "it is stored once"; fi

# --- Editing -------------------------------------------------------------------

echo "Editing"
api GET state
revision=$(first_field revision)
sed 's/^{"site"://; s/,"live":.*$//; s/,"has_draft":.*$//' "$tmp/body" > "$tmp/site"
gallery='{"slug":"prints","name":"Smoke prints","photos":["studio\/turned.jpg","coast\/new.jpg"]}'
sed 's/"identity":{"name":"[^"]*"/"identity":{"name":"Smoke and mirrors"/; s/"galleries":\[\]/"galleries":['"$gallery"']/' \
  "$tmp/site" > "$tmp/draft"
api PUT draft -H "If-Match: $revision" -H 'Content-Type: application/json' -d "@$tmp/draft"
is "save a draft" "$status" 200
saved=$(first_field revision)
api PUT draft -H "If-Match: $revision" -H 'Content-Type: application/json' -d "@$tmp/draft"
is "an outdated draft is a conflict" "$status" 409
ask "$url/"
body_lacks "visitors do not see it" "Smoke and mirrors"
tag=$(header etag)
ask "$url/?preview=draft"
body_lacks "nor with the preview address" "Smoke and mirrors"
ask -b "$tmp/jar" "$url/?preview=draft"
body_has "the owner does" "Smoke and mirrors"
body_has "the editor can recognise the preview" "data-preview"
head_has "and it is not cached" '^cache-control:.*no-store'
gets "the sign-in page during a draft" 200 "$url/admin/index.html"
body_lacks "the draft name stays private" "Smoke and mirrors"
api POST publish
is "publishing needs to say what" "$status" 428
api POST publish -H "If-Match: $revision"
is "an outdated window cannot publish" "$status" 409
api POST publish -H "If-Match: $saved"
is "publish" "$status" 200
ask "$url/"
body_has "now everyone does" "Smoke and mirrors"
gets "the sign-in page after publishing" 200 "$url/admin/"
body_has "the sign has the published name" "Smoke and mirrors"
gets "the new gallery is there" 200 "$url/galleries/prints/"
body_has "with its photos" "studio/turned.jpg"
gets "a category has the same kind of page" 200 "$url/galleries/coast/"
body_has "with its photos" "coast/wide.jpg"
body_has "and a way on to the next" "next__link"
gets "the old 304 is over" 200 -H "If-None-Match: $tag" "$url/"

echo "Moving"
api POST photos/coast/new.jpg/move -H 'Content-Type: application/json' -d '{"to":"studio"}'
is "move a photo" "$status" 200
if [ -f "$data/photos/studio/new.jpg" ] && [ ! -e "$data/photos/coast/new.jpg" ]; then ok "so does its file"; else no "so does its file"; fi
ask "$url/galleries/prints/"
body_has "its gallery follows" "studio/new.jpg"
gets "another file in its place" 200 -b "$tmp/jar" -X PUT -H 'X-Phos: 1' -T "$here/smoke/wide.jpg" "$url/api/photos/studio/new.jpg?replace=1"
if cmp -s "$here/smoke/wide.jpg" "$data/photos/studio/new.jpg"; then ok "that file is stored"; else no "that file is stored"; fi
if developed 0; then ok "and developed"; else no "and developed" "$done_ of $total after a minute"; fi
gets "the one before is off the web" 404 "$url/p/$sent/480.jpg"
if removed "$data/cache/$sent"; then ok "and gone from the cache"; else no "and gone from the cache"; fi
api PATCH photos/studio/new.jpg -H 'X-Phos-Print: 0123456789abcdef01234567' -H 'Content-Type: application/json' -d '{"title":"Another one"}'
is "words for the picture that was there are not for this one" "$status" 412
mkdir "$data/photos/old times "
cp "$here/smoke/turned.jpg" "$data/photos/old times /turned.jpg"
api POST library/rescan
is "look for new folders" "$status" 200
api PATCH 'photos/old%20times%20%7C/turned.jpg' -H 'Content-Type: application/json' -d '{"title":"By the sea"}'
is "a folder whose name ends in a space" "$status" 200
if grep -q 'title: By the sea' "$data/photos/old times /_meta.yaml"; then ok "keeps its words"; else no "keeps its words"; fi
api DELETE 'photos/old%20times%20%7C/turned.jpg'
is "delete a photo" "$status" 200
if [ -n "$(find "$data/photos/.trash" -name turned.jpg)" ] && [ ! -e "$data/photos/old times /turned.jpg" ]; then ok "it is in the trash"; else no "it is in the trash"; fi
gets "another photo with the same file stays" 200 "$url/p/$key/$width.jpg"

echo "Contact form"
gets "an incomplete letter" 400 -X POST -d 'name=Ada&email=ada%40example.com' "$url/contact"
head_has "without scripts the error is a page" '^content-type: text/html'
body_has "the page explains what to change" "Write a message."
body_has "a way back to the form" 'href="/contact/"'
gets "a letter" 303 -X POST -d 'name=Ada&email=ada%40example.com&message=Hello+from+the+smoke+test' "$url/contact"
is "thanks the sender" "$(header location | sed 's#^http://[^/]*##')" "/contact/?sent=1"
gets "a letter from a robot" 303 -X POST -d 'name=Bot&email=bot%40example.com&message=Buy+now&website=http://spam' "$url/contact"
api GET messages
body_has "the letter arrived" "Hello from the smoke test"
body_lacks "the robot's did not" "Buy now"

# --- Break-in attempts -----------------------------------------------------------

echo "Staying inside"
echo "top secret" > "$data/config/secret.txt"
for path in /../config/secret.txt /assets/x/../../../config/secret.txt /assets/x/..%2f..%2f..%2fconfig%2fsecret.txt \
  /p/../config/secret.txt /p/..%2f..%2fconfig/secret.txt /p/..%2fconfig/1.jpg /photos/%2e%2e/%2e%2e/config/secret.txt \
  /admin/../config/secret.txt /config/secret.txt /photos/coast/wide.jpg /etc/passwd /.env /assets/x/%00 /%ff%fe /%; do
  ask "$url$path"
  if grep -q 'top secret\|root:' "$tmp/body"; then no "$path" "leaks"
  else case $status in 3*|4*) ok "$path" ;; *) no "$path" "got $status" ;; esac; fi
done
for path in ..%2f..%2fescaped/x.jpg coast/..%2f..%2fescaped.jpg coast/.hidden.jpg coast/x.html ..%2fconfig/escaped.jpg; do
  ask -b "$tmp/jar" -X PUT -H 'X-Phos: 1' -T "$here/smoke/upload.jpg" "$url/api/photos/$path"
  case $status in 4*) ok "upload to $path is refused" ;; *) no "upload to $path is refused" "got $status" ;; esac
done
strays=$(find "$tmp" -name '*escaped*' -o -name .hidden.jpg)
if [ -z "$strays" ]; then ok "nothing was written outside"; else no "nothing was written outside" "$strays"; fi
ask "$url/healthz"
is "still standing" "$status" 200

# --- Restart ---------------------------------------------------------------------

echo "Restart"
stop
is "SIGTERM ends it cleanly" "$code" 0
start
ask "$url/"
body_has "the published site is back" "Smoke and mirrors"
ask "$url/galleries/prints/"
body_has "so are the photos" "studio/new.jpg"
gets "already developed" 200 "$url/p/$key/$width.jpg"
sign_in "signing in"
api GET messages
body_has "the letter is kept" "Hello from the smoke test"
stop
strays=$(find "$data/config" "$data/cache" "$data/photos" ! -user "$(id -u)" | head -n 3)
if [ -z "$strays" ]; then ok "every file belongs to its owner"; else no "every file belongs to its owner" "$strays"; fi

echo
if [ $failed -gt 0 ]; then
  echo "$failed of $((passed + failed)) checks failed. The end of the log:"
  log | tail -n 15
  exit 1
fi
echo "All $passed checks passed."
