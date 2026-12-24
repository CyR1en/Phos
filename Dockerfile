# syntax=docker/dockerfile:1

# Compiles on the machine that runs the build, for the machine that will run the image.
FROM --platform=$BUILDPLATFORM debian:trixie-slim AS builder

RUN dpkg --add-architecture amd64 \
 && dpkg --add-architecture arm64 \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates curl git clang lld musl-dev:amd64 musl-dev:arm64 \
 && rm -rf /var/lib/apt/lists/*

# Blood has no stable release yet: the version and both checksums change together.
ARG BLOOD_VERSION=0.0.20
ARG BLOOD_SHA256_AMD64=84c56ebaf9043debfb346ecb1e1463bfe58f95ad533884f2b26b890d7d7d91c7
ARG BLOOD_SHA256_ARM64=0a743a752bc9577bb88f3b4a73ca159025f5397d893754c868adaec1799b280c
ARG BUILDARCH
RUN set -eu; \
    case "$BUILDARCH" in \
      amd64) host=linux-x86_64 sum=$BLOOD_SHA256_AMD64 ;; \
      arm64) host=linux-arm64 sum=$BLOOD_SHA256_ARM64 ;; \
      *) echo "Blood has no compiler for $BUILDARCH" >&2; exit 1 ;; \
    esac; \
    curl --proto '=https' --tlsv1.2 --retry 3 -fsSL -o /tmp/blood.tar.gz \
      "https://github.com/anomalyco/blood/releases/download/v$BLOOD_VERSION/blood-$BLOOD_VERSION-$host.tar.gz"; \
    echo "$sum  /tmp/blood.tar.gz" | sha256sum -c -; \
    mkdir /opt/blood; \
    tar -xzf /tmp/blood.tar.gz -C /opt/blood; \
    rm /tmp/blood.tar.gz; \
    ln -s /opt/blood/blood /usr/local/bin/blood; \
    blood --version

WORKDIR /src
COPY package.blood package.lock ./
# Fails if the packages no longer match the lock file.
RUN cp package.lock /tmp/package.lock && blood pkg fetch && cmp package.lock /tmp/package.lock

COPY src src
ARG TARGETARCH
# A static musl binary for any x86-64 or arm64 CPU. The cache mounts make a rebuild take seconds.
RUN --mount=type=cache,target=/root/.cache/blood/objs \
    --mount=type=cache,target=/src/.blood/store-main \
    set -eu; \
    case "$TARGETARCH" in \
      amd64) triple=x86_64-unknown-linux-musl ;; \
      arm64) triple=aarch64-unknown-linux-musl ;; \
      *) echo "Phos is built for amd64 and arm64, not $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    mkdir -p build; \
    BLOOD_CPU=generic blood build --release --target "$triple" -o build/phos

FROM alpine:3.23

# curl and the certificates send the contact form's mail; su-exec drops root at start.
RUN apk add --no-cache ca-certificates curl su-exec \
 && mkdir /photos /config /cache

ENV HOST=0.0.0.0 LISTEN_PORT=8080 WEB_DIR=/app/web

COPY --chmod=755 docker/entrypoint.sh /entrypoint.sh
COPY web /app/web
COPY --from=builder /src/build/phos /app/phos

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s --retries=3 \
  CMD curl -fsS -o /dev/null "http://127.0.0.1:$LISTEN_PORT/healthz"

ENTRYPOINT ["/entrypoint.sh"]
CMD ["/app/phos"]
