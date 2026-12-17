# Loomwork API edge gateway: Caddy (Apache-2.0) with deploy/gateway/Caddyfile.
# Build context: deploy/gateway
#   docker build -t loomwork-gateway deploy/gateway
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
RUN API_UPSTREAM=http://127.0.0.1:3800 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
# Runs as an unprivileged user; nothing needs to persist
ENV PORT=8080 \
    XDG_CONFIG_HOME=/tmp/caddy-config \
    XDG_DATA_HOME=/tmp/caddy-data
EXPOSE 8080
USER nobody
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
