# Bambuddy Go capture service: training photos of the build plate (PLAN §7.6)
# and print clips (§7.7). No npm dependencies, so no build step; ffmpeg encodes
# the clips.

FROM node:24-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY *.mjs ./
# Defaults match docker-compose.yml: host networking, Bambuddy on the same VM,
# photos and clips in the volumes mounted at /data and /clips.
ENV NODE_ENV=production \
    LISTEN=127.0.0.1:8081 \
    BAMBUDDY_URL=http://127.0.0.1:8000 \
    DATA_DIR=/data \
    CLIPS_DIR=/clips
RUN mkdir -p /data /clips && chown node:node /data /clips
USER node
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- "http://${LISTEN}/training/health" >/dev/null || exit 1
CMD ["node", "server.mjs"]
