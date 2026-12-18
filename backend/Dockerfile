# Stage 1: Compile TypeScript ESM service
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY sql ./sql
COPY src ./src
RUN npm run build

# Stage 2: Minimal production runtime with FFmpeg built-in
FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache ffmpeg wget \
  # Posters and story reels need these FFmpeg filters (libass text and shapes, cards, zoom, masks).
  && for f in ass perspective alphamerge overlay crop fade amix; do \
       ffmpeg -hide_banner -filters 2>/dev/null | grep -qE "^ [.A-Z|]+ $f " || { echo "ffmpeg lacks the $f filter"; exit 1; }; \
     done

ENV NODE_ENV=production
ENV SERVICES_PORT=4000
ENV FFMPEG_PATH=ffmpeg
ENV MEDIA_OUTPUT_DIR=/app/output

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY sql ./sql
COPY assets ./assets
# Workspaces for the read-only insights jobs (src/insights/workspaces.ts) and their labelled fixtures.
COPY config ./config
RUN mkdir -p /app/output

EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/health || exit 1

CMD ["node", "dist/server.js"]
