# Build the app, then serve it with nginx (which also proxies /api/ to Bambuddy).

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:stable-alpine
# Defaults match docker-compose.yml: host networking, Bambuddy on the same VM.
# NGINX_ENVSUBST_FILTER limits template substitution to these variables.
ENV LISTEN=127.0.0.1:8080 \
    BAMBUDDY_UPSTREAM=http://127.0.0.1:8000 \
    CAPTURE_UPSTREAM=http://127.0.0.1:8081 \
    NGINX_ENVSUBST_FILTER='^(LISTEN|BAMBUDDY_UPSTREAM|CAPTURE_UPSTREAM)$'
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- "http://${LISTEN}/healthz" >/dev/null || exit 1
