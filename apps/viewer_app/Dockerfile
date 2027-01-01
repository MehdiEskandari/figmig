# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Local HTTP image for the release artifact. Run `npm run production:build`
# before building this image. Production TLS/proxying uses
# deploy/production/web.Dockerfile and deploy/production/nginx.conf.
FROM nginx:1.30.4-alpine-slim@sha256:ddde39c6e51f02fde7410c2e9c234cf2d0a4c7bdbbe176aeb37d8ad7ab4eb58c

RUN rm -f /etc/nginx/conf.d/default.conf \
    && mkdir -p /tmp/client_temp /tmp/proxy_temp /tmp/fastcgi_temp /tmp/uwsgi_temp /tmp/scgi_temp \
    && chown -R nginx:nginx /tmp/client_temp /tmp/proxy_temp /tmp/fastcgi_temp /tmp/uwsgi_temp /tmp/scgi_temp /var/cache/nginx

COPY --chown=nginx:nginx apps/viewer_app/nginx-main.conf /etc/nginx/nginx.conf
COPY --chown=nginx:nginx apps/viewer_app/nginx.conf /etc/nginx/conf.d/viewer.conf
COPY --chown=nginx:nginx dist/web/ /usr/share/nginx/html/

USER nginx
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
