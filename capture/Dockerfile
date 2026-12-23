# Bambuddy Go capture service: training photos of the build plate (PLAN §7.6).
# One file, no dependencies, so no build step.

FROM node:24-alpine
WORKDIR /app
COPY server.mjs ./
# Defaults match docker-compose.yml: host networking, Bambuddy on the same VM,
# photos in the volume mounted at /data.
ENV NODE_ENV=production \
    LISTEN=127.0.0.1:8081 \
    BAMBUDDY_URL=http://127.0.0.1:8000 \
    DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- "http://${LISTEN}/training/health" >/dev/null || exit 1
CMD ["node", "server.mjs"]
