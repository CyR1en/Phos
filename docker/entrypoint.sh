#!/bin/sh
# Gives the mounted folders to PUID:PGID, then runs Phos as that user.
set -eu

# In the container the folders are fixed and only LISTEN_PORT sets the port. A 1.x compose file
# hands over the host's PORT, PHOTOS_PATH and CONFIG_DIR from .env, which mean nothing in here.
unset PORT
export PHOTOS_PATH="${PHOTOS_SOURCE:-/photos}" CONFIG_DIR=/config CACHE_DIR=/cache

# Started with `--user`: there is nothing to give away and no root to drop.
[ "$(id -u)" = 0 ] || exec "$@"

uid=${PUID:-1001}
gid=${PGID:-1001}
case "$uid$gid" in
  *[!0-9]*) echo "phos: PUID and PGID must be numbers, not \"$uid\" and \"$gid\"" >&2; exit 1 ;;
esac

for dir in "$PHOTOS_PATH" "$CONFIG_DIR" "$CACHE_DIR"; do
  find "$dir" \( ! -user "$uid" -o ! -group "$gid" \) -exec chown -h "$uid:$gid" {} + 2>/dev/null ||
    echo "phos: some files in $dir could not be given to $uid:$gid" >&2
done
# The database holds the mail password.
su-exec "$uid:$gid" chmod 750 "$CONFIG_DIR" 2>/dev/null || true

exec su-exec "$uid:$gid" "$@"
