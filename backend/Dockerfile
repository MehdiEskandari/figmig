# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Multi-stage image for the Rust workspace.
#
# Build context is expected to be the project root (so the build can
# see both `backend/` and any sibling artifacts that may be needed).
# `docker-compose.yml` already sets `context: ..` for this reason.
#
# Single image, multiple bins:
#   - figma-api
#   - figma-realtime
#   - figma-worker
#   - figma-converter
#   - figma-cli (used for `migrate`)
#
# The runtime stage doesn't set a default CMD — `docker-compose.yml`
# picks the binary per service via `command:` so we get one image
# shared across all four services. Smaller registry footprint and
# guaranteed-identical dependency versions across services.

# ── Build stage ────────────────────────────────────────────────────────
FROM rust:1.91.1-slim-bookworm@sha256:8514999d4786ef12efe89239e86b3d0a021b94b9d35108c8efe6c79ca7dc1a65 AS builder

ENV CARGO_TERM_COLOR=always \
    CARGO_INCREMENTAL=0 \
    RUST_BACKTRACE=1 \
    RUSTUP_TOOLCHAIN=1.91.1 \
    SQLX_OFFLINE=true

# Native deps required by the workspace's crates.
# - build-essential: gcc/g++/make for any crate with a `build.rs`
#   that compiles C (ring, openssl-sys, prost-build, librdkafka-sys,
#   etc.). The `slim` rust image ships rustc + cargo only.
# - pkg-config + libssl-dev: openssl-sys's link-time discovery.
# - ca-certificates: cargo fetches from crates.io over TLS.
# - git: crates.io sparse index + any git-source deps in Cargo.toml.
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential \
        pkg-config \
        libssl-dev \
        ca-certificates \
        git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# Pull the workspace in. We copy the whole `backend/` subtree because
# the workspace `Cargo.toml` lists every crate explicitly, and `cargo
# fetch --locked` walks all of them. Migrations also ride along so
# `figma-cli migrate` can run without remounting them at runtime.
# The pinned base image already contains Rust 1.91.1. Do not copy the local
# rust-toolchain file here: its developer-only rustfmt/clippy components would
# make a production build depend on extra Rustup downloads.
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/.sqlx ./.sqlx
COPY backend/crates ./crates
COPY backend/migrations ./migrations

# Cache dependency downloads in their own layer.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    cargo fetch --locked

# Compile every binary in the workspace.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/target \
    cargo build --release --locked --bins && \
    mkdir -p /out && \
    cp target/release/figma-api \
       target/release/figma-realtime \
       target/release/figma-worker \
       target/release/figma-converter \
       target/release/figma-cli \
       target/release/figma-healthcheck \
       /out/

# ── Runtime stage ──────────────────────────────────────────────────────
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:66aa873a4a14fb164aa01296058efd8253744606d72715e45acface073359faa AS runtime

ENV PATH=/usr/local/bin

WORKDIR /app

# Binaries land in /usr/local/bin so `command: ["figma-api"]` in
# docker-compose resolves via $PATH.
COPY --from=builder /out/figma-api       /usr/local/bin/figma-api
COPY --from=builder /out/figma-realtime  /usr/local/bin/figma-realtime
COPY --from=builder /out/figma-worker    /usr/local/bin/figma-worker
COPY --from=builder /out/figma-converter /usr/local/bin/figma-converter
COPY --from=builder /out/figma-cli       /usr/local/bin/figma-cli
COPY --from=builder /out/figma-healthcheck /usr/local/bin/figma-healthcheck

# Migrations ship in the image so `figma-cli migrate` works without
# a host mount. UID/GID 65532 is distroless' nonroot identity.
COPY --from=builder --chown=65532:65532 /build/migrations /app/migrations

USER 65532:65532

# Document the ports each binary may bind. docker-compose still
# decides which to actually publish; EXPOSE is informational.
EXPOSE 8080 8081 8082 8083
