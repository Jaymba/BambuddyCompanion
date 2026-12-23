# Bambuddy Go capture service: training photos of the build plate (PLAN §7.6)
# and notifications to phones (PLAN §7.7). No dependencies, so no build step.

FROM node:24-alpine
WORKDIR /app
COPY *.mjs ./
# Defaults match docker-compose.yml: host networking, Bambuddy on the same VM,
# photos in the volume mounted at /data, notification keys and phones at /state.
ENV NODE_ENV=production \
    LISTEN=127.0.0.1:8081 \
    BAMBUDDY_URL=http://127.0.0.1:8000 \
    DATA_DIR=/data \
    STATE_DIR=/state
# A new named volume copies this folder's owner, so /state needs no chown on the host.
RUN mkdir -p /data /state && chown node:node /data /state
USER node
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- "http://${LISTEN}/training/health" >/dev/null || exit 1
CMD ["node", "server.mjs"]
