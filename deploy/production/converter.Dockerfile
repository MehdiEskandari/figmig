# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
FROM node:24-alpine@sha256:a0b9bf06e4e6193cf7a0f58816cc935ff8c2a908f81e6f1a95432d679c54fbfd AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --workspaces=false \
    && npm cache clean --force

FROM alpine:3.24@sha256:28bd5fe8b56d1bd048e5babf5b10710ebe0bae67db86916198a6eec434943f8b

RUN apk add --no-cache ca-certificates "nodejs>=24.18.1-r0" python3 \
    && addgroup -S -g 10001 figmig \
    && adduser -S -D -H -u 999 -G figmig -s /sbin/nologin figmig

WORKDIR /app
COPY --from=dependencies --chown=figmig:figmig /app/node_modules ./node_modules

COPY --chown=figmig:figmig figma9.py parse_canvas.cjs ./
COPY --chown=figmig:figmig apps/__init__.py apps/figmig-favicon.svg ./apps/
COPY --chown=figmig:figmig \
    apps/converter_app/__init__.py \
    apps/converter_app/manifest_compatibility.py \
    apps/converter_app/parity_corpus.py \
    apps/converter_app/pipeline.py \
    apps/converter_app/portable_snapshot.py \
    apps/converter_app/server.py \
    ./apps/converter_app/
RUN mkdir -p /app/apps/converter_app/jobs \
    && chown -R figmig:figmig /app/apps/converter_app/jobs

ENV FIGMA_DECODER_NODE=/usr/bin/node \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

USER figmig
EXPOSE 8123
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:8123/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["python3", "apps/converter_app/server.py", "--host", "0.0.0.0", "--port", "8123"]
